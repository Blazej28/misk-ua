import { apiError } from '@/lib/http/api-errors'
import { keyRateLimited } from '@/lib/security/ip-rate-limit'
import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { emailConfigured, sendEmail, EMAIL_NOT_CONFIGURED } from '@/lib/email/send'
import { brandedFrom, companyEmailHtml } from '@/lib/email/brand-layout'
import {
  EMAIL_ATTACHMENT_MAX,
  SHARE_DAYS,
  safeStorageName,
  shareMessage,
  signedFileName,
  needsSignatureReview,
} from '@/lib/hr/contracts/esign'
import {
  ESIGN_BUCKET,
  ESIGN_DOC_COLUMNS,
  closeSignedContract,
  newShareToken,
  saveSignedVersion,
  type SourceDoc,
} from '@/lib/hr/contracts/esign-server'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 20 * 1024 * 1024

const baseUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://mojasuperksiegowa.pl').replace(/\/$/, '')

/**
 * Podpis umowy Profilem Zaufanym (Kadry → Umowy):
 *  POST { action: 'prepare', id, file_name, size } → adres wysyłki podpisanego pliku
 *  POST { action: 'confirm', id, path, file_name, mime_type, size } → zapis wersji z podpisem (1 albo 2 podpisy)
 *  POST { action: 'share', id, email? } → link dla pracownika (14 dni), opcjonalnie e-mail z umową w załączniku
 *  POST { action: 'accept', id } → człowiek sprawdził plik z dwoma podpisami i zatwierdza umowę jako podpisaną
 *  POST { action: 'unshare', id } → wyłącza link
 * `id` = dokument, z którego powstaje następna wersja (oryginał → 1 podpis → 2 podpisy).
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const id = typeof body.id === 'string' ? body.id : null
  if (!id) return jsonError(400, 'Brak umowy')
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('attendance_worker_documents')
    .select(
      'id, company_id, worker_id, name, kind, storage_path, mime_type, size_bytes, signed, signed_from_id, e_signatures, share_token, share_expires_at',
    )
    .eq('id', id)
    .maybeSingle()
  if (!doc) return apiError(404, 'contract_not_found')
  const auth = await requireHrAccess(doc.company_id as string, { write: true })
  if (auth.error) return auth.error
  const source = doc as unknown as SourceDoc & {
    storage_path: string
    mime_type: string | null
    size_bytes: number | null
    share_token: string | null
    share_expires_at: string | null
    signed: boolean | null
    signed_from_id: string | null
  }
  const prefix = `hr/${source.company_id}/${source.worker_id}/`

  if (body.action === 'prepare') {
    if (Number(body.size ?? 0) > MAX_BYTES) return apiError(400, 'file_max_20mb')
    const name = signedFileName(source.name, String(body.file_name ?? 'umowa.pdf'), (source.e_signatures ?? 0) + 1)
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeStorageName(name, 'umowa.pdf')
    const { data, error } = await supabase.storage.from(ESIGN_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return jsonError(500, 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return apiError(400, 'file_path_invalid')
    const r = await saveSignedVersion({
      source,
      path,
      fileName: String(body.file_name ?? 'umowa.pdf'),
      mimeType: typeof body.mime_type === 'string' ? body.mime_type : null,
      size: Number(body.size ?? 0),
      createdBy: auth.access.user.id,
      minSignatures: (source.e_signatures ?? 0) + 1,
    })
    if ('error' in r) return jsonError(400, r.error)
    return NextResponse.json({ file: r.doc, review: r.review })
  }

  if (body.action === 'accept') {
    if (!needsSignatureReview(source)) return jsonError(409, 'Ta umowa nie czeka na sprawdzenie podpisów')
    const { error } = await supabase
      .from('attendance_worker_documents')
      .update({ signed: true })
      .eq('id', source.id)
      .eq('company_id', source.company_id)
    if (error) return jsonError(500, 'Nie udało się zatwierdzić umowy')
    await closeSignedContract({
      companyId: source.company_id,
      workerId: source.worker_id,
      documentId: source.id,
      sourceId: source.signed_from_id,
      userId: auth.access.user.id,
    })
    return NextResponse.json({ success: true })
  }

  if (body.action === 'unshare') {
    await supabase
      .from('attendance_worker_documents')
      .update({ share_token: null, share_expires_at: null })
      .eq('id', source.id)
    return NextResponse.json({ success: true })
  }

  if (body.action === 'share') {
    if (!source.e_signatures) return jsonError(400, 'Najpierw podpisz umowę Profilem Zaufanym i wgraj podpisany plik')
    const valid =
      source.share_token && source.share_expires_at && Date.parse(source.share_expires_at) > Date.now() + 86_400_000
    const token = valid ? source.share_token! : newShareToken()
    const expires = valid ? source.share_expires_at! : new Date(Date.now() + SHARE_DAYS * 86_400_000).toISOString()
    if (!valid) {
      const { error } = await supabase
        .from('attendance_worker_documents')
        .update({ share_token: token, share_expires_at: expires })
        .eq('id', source.id)
      if (error) return jsonError(500, 'Nie udało się utworzyć linku')
    }
    const [{ data: worker }, { data: company }] = await Promise.all([
      supabase
        .from('attendance_workers')
        .select('first_name, last_name, phone')
        .eq('id', source.worker_id)
        .maybeSingle(),
      supabase.from('companies').select('name').eq('id', source.company_id).maybeSingle(),
    ])
    const url = `${baseUrl()}/podpis/${token}`
    const days = Math.max(1, Math.round((Date.parse(expires) - Date.now()) / 86_400_000))
    const workerName = worker ? `${worker.first_name} ${worker.last_name}` : ''
    const message = shareMessage({ company: (company?.name as string) || 'Firma', worker: workerName, url, days })
    let emailed = false
    const email = typeof body.email === 'string' ? body.email.trim() : ''
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return apiError(400, 'invalid_email')
      if (!emailConfigured()) return jsonError(400, EMAIL_NOT_CONFIGURED)
      // E-mail na dowolny adres: limit na osobę, nie na IP (audyt A1-06, F1-03)
      if (await keyRateLimited('hr-email', auth.access.user.id, 30, 60 * 60_000))
        return jsonError(429, 'Za dużo wysłanych e-maili w ciągu godziny – spróbuj później albo skopiuj link.')
      const attachments: { filename: string; content: string }[] = []
      if ((source.size_bytes ?? 0) <= EMAIL_ATTACHMENT_MAX) {
        const { data: blob } = await supabase.storage.from(ESIGN_BUCKET).download(source.storage_path)
        if (blob)
          attachments.push({ filename: source.name, content: Buffer.from(await blob.arrayBuffer()).toString('base64') })
      }
      const res = await sendEmail({
        from: company?.name ? brandedFrom(company.name as string) : undefined,
        to: [email],
        replyTo: auth.access.user.email ?? null,
        subject: `Umowa do podpisu Profilem Zaufanym – ${(company?.name as string) || 'firma'}`,
        text: message,
        html: companyEmailHtml((company?.name as string) || '', message, { label: 'Otwórz umowę do podpisu', url }),
        attachments,
      })
      if ('error' in res) {
        console.error('[email]', res.error)
        return jsonError(502, 'Nie udało się wysłać e-maila. Spróbuj ponownie za chwilę.')
      }
      emailed = true
    }
    const { data: fresh } = await supabase
      .from('attendance_worker_documents')
      .select(ESIGN_DOC_COLUMNS)
      .eq('id', source.id)
      .single()
    return NextResponse.json({ url, message, expires_at: expires, phone: worker?.phone ?? null, emailed, file: fresh })
  }

  return apiError(400, 'unknown_action')
}
