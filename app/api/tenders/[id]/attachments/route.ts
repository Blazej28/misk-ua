import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { safeFileName } from '@/lib/tenders/files'
import {
  TENDER_FILE_MAX_BYTES,
  TENDER_FILES_BUCKET,
  TENDER_FILES_MAX,
  loadTenderMark,
  saveTenderFiles,
  tenderFilesPrefix,
  type TenderAttachment,
} from '@/lib/tenders/attachments'

export const dynamic = 'force-dynamic'

/** GET /api/tenders/[id]/attachments?company_id=…&path=… — pobranie pliku przetargu (krótki link do magazynu). */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  const db = createServiceRoleClient()
  const mark = await loadTenderMark(db, companyId!, id)
  const file = (mark?.files ?? []).find(f => f.path === sp.get('path'))
  if (!file) return NextResponse.json({ error: 'Nie znaleziono pliku' }, { status: 404 })
  const { data, error } = await db.storage.from(TENDER_FILES_BUCKET).createSignedUrl(file.path, 300, { download: file.name })
  if (error || !data) return dbError(error?.message ?? 'Nie udało się pobrać pliku')
  return NextResponse.redirect(data.signedUrl)
}

/**
 * POST /api/tenders/[id]/attachments — pliki firmy przy przetargu (SWZ, przedmiar, formularze pobrane z platformy):
 *  { action: 'prepare', company_id, file_name, size } → { path, token } (wysyłka prosto do magazynu)
 *  { action: 'add', company_id, path, file_name, mime_type, size } → { files }
 *  { action: 'remove', company_id, path } → { files }
 * Dodanie pliku oznacza przetarg „Obserwuj” (gdy nie był oznaczony).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Brak przetargu' }, { status: 400 })
  const db = createServiceRoleClient()
  const { data: tender } = await db.from('public_tenders').select('id').eq('id', id).maybeSingle()
  if (!tender) return NextResponse.json({ error: 'Nie znaleziono przetargu' }, { status: 404 })
  const prefix = tenderFilesPrefix(companyId!, id)
  const mark = await loadTenderMark(db, companyId!, id)
  const files = mark?.files ?? []

  if (body.action === 'prepare') {
    if (Number(body.size ?? 0) > TENDER_FILE_MAX_BYTES) return NextResponse.json({ error: 'Plik może mieć najwyżej 30 MB' }, { status: 400 })
    if (files.length >= TENDER_FILES_MAX) return NextResponse.json({ error: `Przy przetargu może być najwyżej ${TENDER_FILES_MAX} plików` }, { status: 400 })
    const path = prefix + crypto.randomUUID().slice(0, 8) + '/' + safeFileName(String(body.file_name ?? 'dokument'))
    const { data, error } = await db.storage.from(TENDER_FILES_BUCKET).createSignedUploadUrl(path)
    if (error || !data) return dbError(error?.message ?? 'Nie udało się przygotować wysyłki')
    return NextResponse.json({ path: data.path, token: data.token })
  }

  if (body.action === 'add') {
    const path = String(body.path ?? '')
    if (!path.startsWith(prefix) || path.includes('..')) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
    if (files.some(f => f.path === path)) return NextResponse.json({ files })
    const entry: TenderAttachment = {
      path,
      name: String(body.file_name ?? 'dokument').slice(0, 200),
      mime: typeof body.mime_type === 'string' && body.mime_type ? body.mime_type : null,
      size: Math.max(0, Number(body.size ?? 0)),
      added_at: new Date().toISOString(),
    }
    const next = [...files, entry]
    const { error } = await saveTenderFiles(db, companyId!, id, next, g.user.id)
    if (error) return dbError(error.message)
    return NextResponse.json({ files: next })
  }

  if (body.action === 'remove') {
    const path = String(body.path ?? '')
    const next = files.filter(f => f.path !== path)
    if (next.length === files.length) return NextResponse.json({ files })
    const { error } = await saveTenderFiles(db, companyId!, id, next, g.user.id)
    if (error) return dbError(error.message)
    if (path.startsWith(prefix)) await db.storage.from(TENDER_FILES_BUCKET).remove([path]).catch(() => undefined)
    return NextResponse.json({ files: next })
  }

  return NextResponse.json({ error: 'Nieznana operacja' }, { status: 400 })
}
