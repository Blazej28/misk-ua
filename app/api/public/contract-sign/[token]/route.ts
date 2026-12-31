import crypto from 'crypto'
import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { ipRateLimited } from '@/lib/security/ip-rate-limit'
import { ESIGN_BUCKET, saveSignedVersion, type SourceDoc } from '@/lib/hr/contracts/esign-server'
import { safeStorageName, signedFileName } from '@/lib/hr/contracts/esign'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 20 * 1024 * 1024
const err = (status: number, error: string) => NextResponse.json({ error: safeErrorText(error) }, { status, headers: { 'Cache-Control': 'no-store' } })

/** Umowa udostępniona pracownikowi linkiem (losowy token, ważny 14 dni). */
async function byToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { error: err(404, 'Link nie istnieje') }
  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase
    .from('attendance_worker_documents')
    .select('id, company_id, worker_id, name, storage_path, e_signatures, share_expires_at')
    .eq('share_token', token)
    .maybeSingle()
  if (!doc) return { error: err(404, 'Link nie istnieje albo firma go wyłączyła. Poproś o nowy.') }
  if (!doc.share_expires_at || Date.parse(doc.share_expires_at as string) < Date.now()) return { error: err(410, 'Link wygasł. Poproś firmę o nowy.') }
  return { doc: doc as unknown as SourceDoc & { storage_path: string; share_expires_at: string } }
}

async function returned(docId: string) {
  const { data } = await createServiceRoleClient()
    .from('attendance_worker_documents')
    .select('id, created_at')
    .eq('signed_from_id', docId)
    .gte('e_signatures', 2)
    .order('created_at', { ascending: false })
    .limit(1)
  return data?.[0] ?? null
}

/** GET → dane umowy i link do pobrania (1 godzina). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const g = await byToken((await params).token)
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: worker }, { data: link }, done] = await Promise.all([
    supabase.from('companies').select('name').eq('id', g.doc.company_id).maybeSingle(),
    supabase.from('attendance_workers').select('first_name, last_name').eq('id', g.doc.worker_id).maybeSingle(),
    supabase.storage.from(ESIGN_BUCKET).createSignedUrl(g.doc.storage_path, 3600, { download: safeStorageName(g.doc.name) }),
    returned(g.doc.id),
  ])
  return NextResponse.json(
    {
      company_name: company?.name ?? '',
      worker_name: worker ? `${worker.first_name} ${worker.last_name}` : '',
      file_name: g.doc.name,
      signatures: g.doc.e_signatures ?? 0,
      expires_at: g.doc.share_expires_at,
      download_url: link?.signedUrl ?? null,
      returned_at: done?.created_at ?? null,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * POST { action: 'prepare', file_name, size } → adres wysyłki podpisanego pliku
 * POST { action: 'confirm', path, file_name, mime_type, size } → zapis wersji z podpisem pracownika
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const g = await byToken((await params).token)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const size = Number(body.size ?? 0)
  if (size > MAX_BYTES) return err(400, 'Plik może mieć najwyżej 20 MB')
  if (await returned(g.doc.id)) return err(409, 'Podpisana umowa jest już w firmie. Jeśli trzeba podpisać jeszcze raz, poproś o nowy link.')
  const prefix = `hr/${g.doc.company_id}/${g.doc.worker_id}/`
  const supabase = createServiceRoleClient()

  if (body.action === 'prepare') {
    // Limit adresów wysyłki na link: posiadacz linku nie zapełni magazynu firmy (przegląd 15.12, E16)
    if (await ipRateLimited(`contract-sign:${g.doc.id}`, request.headers, 10, 24 * 60 * 60 * 1000))
      return err(429, 'Za dużo prób wysłania pliku. Spróbuj jutro albo poproś pracodawcę o nowy link.')
    const name = signedFileName(g.doc.name, String(body.file_name ?? 'umowa.pdf'), Math.max(2, (g.doc.e_signatures ?? 0) + 1))
    const path = `${prefix}${crypto.randomUUID().slice(0, 8)}/${safeStorageName(name, 'umowa_podpis2.pdf')}`
    const { data, error } = await supabase.storage.from(ESIGN_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return err(500, 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'confirm') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..') || !/^[0-9a-f]{8}\/[\w.-]+_podpis\d\.(pdf|xml)$/.test(path.slice(prefix.length))) return err(400, 'Nieprawidłowa ścieżka pliku')
    const r = await saveSignedVersion({
      source: g.doc,
      path,
      fileName: String(body.file_name ?? 'umowa.pdf'),
      mimeType: typeof body.mime_type === 'string' ? body.mime_type : null,
      size,
      createdBy: null,
      minSignatures: Math.max(2, (g.doc.e_signatures ?? 0) + 1),
    })
    if ('error' in r) return err(400, r.error)
    const { data: worker } = await supabase.from('attendance_workers').select('first_name, last_name').eq('id', g.doc.worker_id).maybeSingle()
    const who = worker ? `${worker.first_name} ${worker.last_name}` : 'Pracownik'
    await supabase.from('client_notifications').insert({
      company_id: g.doc.company_id,
      title: r.review ? `Umowa do sprawdzenia: ${who}` : `Umowa podpisana: ${who}`,
      body: r.review
        ? `${who} odesłał(a) plik z dwoma podpisami, ale program nie potwierdził, że to ta sama umowa. Otwórz plik w Kadry → Umowy, sprawdź podpisy i kliknij „Zatwierdź jako podpisaną”.`
        : `${who} podpisał(a) umowę Profilem Zaufanym i odesłał(a) plik z dwoma podpisami. Obie wersje są w Kadry → Umowy.`,
      type: 'document_received',
      status: 'unread',
      metadata: { kind: 'hr_document', document_id: r.doc.id, link: '/hr/contracts' },
    })
    return NextResponse.json({ success: true })
  }
  return err(400, 'Nieznana akcja')
}
