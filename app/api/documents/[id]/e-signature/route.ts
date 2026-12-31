import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { countSignatures, safeStorageName } from '@/lib/hr/contracts/esign'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { ST } from '@/lib/stamps/texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  xml: 'application/xml',
  p7s: 'application/pkcs7-signature',
  asice: 'application/vnd.etsi.asic-e+zip',
  asics: 'application/vnd.etsi.asic-s+zip',
}

/**
 * POST /api/documents/[id]/e-signature (multipart: file albo plik z magazynu) – plik podpisany poza MiSK
 * (Profil Zaufany na podpis.gov.pl, SK Autogram/eID, UA Дія.Підпис) dopina się do TEGO SAMEGO dokumentu.
 * PDF z podpisem staje się głównym plikiem (oryginał w unsigned_file_*), inny format (.xml, .p7s, .asice) zapisuje się obok.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/.test(id)) return jsonError(404, ST.errNoFile)
  const db = createServiceRoleClient()
  const { data: row } = await db.from('documents').select('*').eq('id', id).maybeSingle()
  if (!row?.company_id) return jsonError(404, ST.errNoFile)
  const companyId = String(row.company_id)
  const g = await requireCompanyAccess(companyId, { view: 'documents', ownOnly: true, write: true })
  if (g.error) return g.error
  if (g.access.user.previewBy) return jsonError(403, ST.errPreview)
  if (g.access.ownOnly && row.uploaded_by !== g.access.user.id) return jsonError(404, ST.errNoFile)
  if ((await hiddenHrDocumentIds(g.access, companyId)).has(id)) return jsonError(404, ST.errNoFile)

  const fd = await request.formData().catch(() => null)
  let file: File | null
  try {
    file = await formFile(fd, companyId)
  } catch (e) {
    return jsonError(400, e instanceof StagedFileError ? safeErrorText(e.message) : ST.errNoFile)
  }
  if (!file) return jsonError(400, ST.errNoFile)
  if (file.size > 25 * 1024 * 1024) return jsonError(400, ST.eSign.errTooBig)
  const ext = (file.name.split('.').pop() ?? '').toLowerCase()
  if (!(ST.eSign.exts as readonly string[]).includes(ext) || !MIME[ext]) return jsonError(400, ST.eSign.errType)
  const bytes = new Uint8Array(await file.arrayBuffer())
  // PDF i XML: musi być w środku podpis elektroniczny (inaczej to zwykły plik, nie wersja podpisana)
  let count = 1
  if (ext === 'pdf' || ext === 'xml') {
    const sig = countSignatures(bytes)
    if (sig.format !== ext || sig.count < 1) return jsonError(400, ST.eSign.errNoSignature)
    count = sig.count
  } else if (bytes.length < 64) return jsonError(400, ST.eSign.errNoSignature)

  const base = String(row.file_name || row.original_file_name || 'dokument').replace(/\.[a-z0-9]{2,5}$/i, '')
  const signedName = `${base} – ${ST.eSign.badge}.${ext}`.slice(-200)
  const now = new Date()
  const path = `documents/${companyId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${Date.now()}-${safeStorageName(signedName, `podpis.${ext}`)}`
  let blob: Awaited<ReturnType<typeof putPrivateFile>>
  try {
    blob = await putPrivateFile(path, Buffer.from(bytes), MIME[ext])
  } catch {
    return jsonError(500, ST.errSave)
  }

  const patch: Record<string, unknown> = {
    e_signature: 'trusted',
    e_signed_at: now.toISOString(),
    e_signed_by: g.access.user.id,
    e_signed_count: count,
    e_signed_file_path: blob.pathname,
    e_signed_file_url: blob.url,
    e_signed_file_name: signedName,
    e_signed_mime: MIME[ext],
    updated_at: now.toISOString(),
  }
  if (ext === 'pdf') {
    // podpisany PDF = główny plik dokumentu (podgląd pokaże wersję z podpisem); oryginał zostaje
    if (!row.unsigned_file_url) {
      patch.unsigned_file_path = row.file_path ?? null
      patch.unsigned_file_url = row.file_url ?? null
    }
    patch.file_path = blob.pathname
    patch.file_url = blob.url
    patch.file_name = signedName
    patch.mime_type = 'application/pdf'
    patch.file_size = bytes.length
  }
  const { error } = await db.from('documents').update(patch).eq('id', id)
  if (error) {
    console.error('[e-signature] update', error.message)
    try {
      const { deletePrivateFiles } = await import('@/lib/storage/private-blob')
      await deletePrivateFiles([blob.pathname])
    } catch {}
    return jsonError(500, /e_signature|column/.test(safeErrorText(error.message)) ? ST.errMissingTable : ST.errSave)
  }
  return NextResponse.json({
    success: true,
    result: {
      kind: 'document',
      id,
      url: ext === 'pdf' ? blob.url : ((row.file_url as string) ?? null),
      name: ext === 'pdf' ? signedName : String(row.file_name ?? signedName),
      eSigned: true,
      signedUrl: blob.url,
      signedName,
      signedMime: MIME[ext],
    },
  })
}
