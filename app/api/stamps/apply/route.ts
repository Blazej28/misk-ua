import { insertDocuments } from '@/lib/documents/store'
import crypto from 'crypto'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { jsonError } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { countSignatures, safeStorageName } from '@/lib/hr/contracts/esign'
import { putPrivateFile } from '@/lib/storage/private-blob'
import { formFile, StagedFileError } from '@/lib/storage/upload-staging'
import { isPdf, parsePlacements, stampPdf } from '@/lib/stamps/pdf'
import { ST } from '@/lib/stamps/texts'
import {
  HR_BUCKET,
  canUseStamp,
  downloadStampImage,
  loadSource,
  missingTable,
  nowLabel,
  sha256,
  stampAccess,
  stampedName,
  type Source,
  type StampRow,
  STAMP_COLUMNS,
} from '@/lib/stamps/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** Rodzaje dokumentów, które po podpisaniu zostają tym samym rodzajem; reszta (np. faktury) trafia jako „inny” – bez drugiej faktury w kosztach. */
const KEEP_TYPES = ['contract', 'note', 'other', 'non_accounting', 'policy']

/**
 * POST /api/stamps/apply – wstawia pieczątki/podpisy na PDF i zapisuje NOWĄ wersję (oryginał zostaje):
 *  JSON { source: { kind: 'document' | 'hr_document', id }, placements: [{ stampId, page, x, y, w, h }] }
 *  multipart { companyId, file (PDF z komputera), placements (JSON) } → nowy dokument w „Moje dokumenty”.
 * Każde użycie trafia do historii (company_stamp_uses): kto, kiedy, które pieczątki, odcisk pliku.
 */
export async function POST(request: NextRequest) {
  const isForm = (request.headers.get('content-type') ?? '').includes('multipart/form-data')
  let companyId: string
  let userId: string
  let bytes: Uint8Array
  let name: string
  let rawPlacements: unknown
  let src: Source | null = null

  if (isForm) {
    const fd = await request.formData().catch(() => null)
    companyId = String(fd?.get('companyId') ?? '')
    const g = await stampAccess(companyId)
    if (g.error) return g.error
    let file: File | null
    try {
      file = await formFile(fd, companyId)
    } catch (e) {
      return jsonError(400, e instanceof StagedFileError ? safeErrorText(e.message) : ST.errNoFile)
    }
    if (!file) return jsonError(400, ST.errNoFile)
    if (file.size > 20 * 1024 * 1024) return jsonError(400, 'Max 20 MB')
    bytes = new Uint8Array(await file.arrayBuffer())
    name = file.name || 'dokument.pdf'
    userId = g.access.user.id
    try {
      rawPlacements = JSON.parse(String(fd?.get('placements') ?? '[]'))
    } catch {
      return jsonError(400, ST.errPlacements)
    }
  } else {
    const body = (await request.json().catch(() => ({}))) as {
      source?: { kind?: string; id?: string }
      placements?: unknown
    }
    const loaded = await loadSource(String(body.source?.kind ?? ''), String(body.source?.id ?? ''))
    if ('error' in loaded) return loaded.error
    src = loaded.source
    companyId = src.companyId
    userId = loaded.user.id
    bytes = src.bytes
    name = src.name
    rawPlacements = body.placements
  }

  // pieczątki: tej firmy, nieusunięte, udostępnione tej osobie; nie w podglądzie „jako inna osoba”
  const g = await stampAccess(companyId)
  if (g.error) return g.error
  if (g.access.preview) return jsonError(403, ST.errPreview)
  // Wynik trafia do „Moje dokumenty”: potrzebne prawo dodawania dokumentów, nie tylko pieczątka (przegląd 15.12, C-8)
  if (isForm || src?.kind === 'document') {
    const w = await requireCompanyAccess(companyId, { permission: 'documents', write: true, ownOnly: true })
    if (w.error) return w.error
  }
  if (src?.kind === 'hr_document') {
    const w = await requireHrAccess(companyId, { write: true })
    if (w.error) return w.error
  }
  const db = g.access.db
  if (!isPdf(bytes)) return jsonError(400, ST.errNotPdf)
  if (countSignatures(bytes).count > 0) return jsonError(400, ST.errSignedPdf)
  const placements = parsePlacements(rawPlacements)
  if (!placements) return jsonError(400, ST.errPlacements)
  const ids = [...new Set(placements.map(p => p.stampId))]
  const { data: rows, error: sErr } = await db
    .from('company_stamps')
    .select(`${STAMP_COLUMNS}, storage_path`)
    .in('id', ids)
    .eq('company_id', companyId)
    .is('deleted_at', null)
  if (sErr) return jsonError(500, missingTable(sErr) ? ST.errMissingTable : safeErrorText(sErr.message))
  const stamps = (rows ?? []) as StampRow[]
  if (stamps.length !== ids.length || stamps.some(s => !canUseStamp(s, userId))) return jsonError(403, ST.errNoAccess)
  const images = new Map<string, Uint8Array>()
  for (const s of stamps) {
    const img = s.storage_path ? await downloadStampImage(db, s.storage_path) : null
    if (!img) return jsonError(404, ST.errNoAccess)
    images.set(s.id, img)
  }

  let out: Uint8Array
  try {
    out = await stampPdf(bytes, placements, images)
  } catch (e) {
    const m = (e as Error).message
    if (m === 'encrypted' || m === 'invalid') return jsonError(400, ST.errPdfLocked)
    if (m === 'page') return jsonError(400, ST.errPlacements)
    console.error('[stamps] stamp error', m)
    return jsonError(500, ST.errSave)
  }

  const { data: me } = await db.from('users').select('name, email').eq('id', userId).maybeSingle()
  const who = (me?.name as string) || (me?.email as string) || ''
  const note = ST.resultNote(who, nowLabel())
  const fileName = stampedName(name)
  const hash = sha256(out)
  let result: { kind: 'document' | 'hr_document'; id: string; url: string | null }

  if (src?.kind === 'hr_document') {
    const row = src.row
    const path = `hr/${companyId}/${row.worker_id}/${crypto.randomUUID().slice(0, 8)}/${safeStorageName(fileName, 'umowa.pdf')}`
    const up = await db.storage.from(HR_BUCKET).upload(path, out, { contentType: 'application/pdf', upsert: false })
    if (up.error) return jsonError(500, ST.errSave)
    const { data, error } = await db
      .from('attendance_worker_documents')
      .insert({
        company_id: companyId,
        worker_id: row.worker_id,
        name: fileName,
        kind: row.kind ?? 'contract',
        storage_path: path,
        mime_type: 'application/pdf',
        size_bytes: out.length,
        signed: false,
        e_signatures: 0,
        signed_from_id: row.id,
        created_by: userId,
        notes: note,
      })
      .select('id')
      .single()
    if (error || !data) {
      await db.storage.from(HR_BUCKET).remove([path])
      return jsonError(500, ST.errSave)
    }
    result = { kind: 'hr_document', id: data.id as string, url: null }
  } else {
    const srcRow = src?.row ?? null
    const now = new Date()
    const path = `documents/${companyId}/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${Date.now()}-${safeStorageName(fileName, 'dokument.pdf')}`
    let blob: Awaited<ReturnType<typeof putPrivateFile>>
    try {
      blob = await putPrivateFile(path, Buffer.from(out), 'application/pdf')
    } catch {
      return jsonError(500, ST.errSave)
    }
    const type = srcRow && KEEP_TYPES.includes(String(srcRow.document_type)) ? String(srcRow.document_type) : 'other'
    const { data, error } = await insertDocuments(db, {
      company_id: companyId,
      file_sha256: hash,
      file_name: fileName,
      original_file_name: fileName,
      document_type: type,
      description: [note, srcRow?.description ? String(srcRow.description) : null]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2000),
      file_path: blob.pathname,
      file_url: blob.url,
      mime_type: 'application/pdf',
      file_size: out.length,
      status: srcRow?.status === 'rejected' ? 'received' : (srcRow?.status as string) || 'received',
      uploaded_by: userId,
      month: (srcRow?.month as string) || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`,
      project_id: (srcRow?.project_id as string) ?? null,
      doc_date: (srcRow?.doc_date as string) ?? null,
      counterparty: (srcRow?.counterparty as string) ?? null,
      is_test_data: false,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    })
      .select('id, file_url')
      .single()
    if (error || !data) {
      console.error('[stamps] document insert', error?.message)
      try {
        const { deletePrivateFiles } = await import('@/lib/storage/private-blob')
        await deletePrivateFiles([blob.pathname])
      } catch {}
      return jsonError(500, ST.errSave)
    }
    result = { kind: 'document', id: data.id as string, url: (data.file_url as string) ?? blob.url }
  }

  const h = await headers()
  await db
    .from('company_stamp_uses')
    .insert({
      company_id: companyId,
      user_id: userId,
      stamp_ids: ids,
      source_kind: src?.kind ?? 'upload',
      source_id: src?.id ?? null,
      source_name: name.slice(0, 200),
      result_kind: result.kind,
      result_id: result.id,
      file_name: fileName,
      file_sha256: hash,
      placements,
      ip: (h.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 60) || null,
    })
    .then(({ error }) => error && console.error('[stamps] history', error.message))

  return NextResponse.json({ success: true, result: { ...result, name: fileName } })
}
