import { NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { checkPdf, PDF_MAX_BYTES } from '@/lib/bank/pdf'
import { importTaxInfoPdf } from '@/lib/tax/import'
import { isSafeBlobPath } from '@/lib/storage/private-blob'
import { isEncryptedPdf, openPdfWithoutPassword } from '@/lib/documents/pdf-password'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * „Informacja o zobowiązaniach podatkowych” od księgowej w PDF → zobowiązania wysłane klientowi.
 *  - multipart: file, company_id, force? – nowy plik,
 *  - JSON { company_id, document_id, force? } – dokument już dodany w „Moje dokumenty”.
 * Rozpoznaje firmę, okres i kwoty, zamyka miesiąc („Podatki do zapłaty”), powiadamia o kwocie do zapłaty
 * i dopasowuje przelewy z wyciągu. Gdy dokument wygląda na inną firmę, nic nie zapisuje (409), chyba że force.
 */
export async function POST(request: NextRequest) {
  const isJson = (request.headers.get('content-type') ?? '').includes('application/json')
  let companyId = ''
  let bytes: Uint8Array
  let fileName = ''
  let force = false
  let documentId: string | null = null

  if (isJson) {
    const body = await request.json().catch(() => ({}))
    companyId = String(body.company_id ?? '')
    const g = await requireCompanyAccess(companyId, { permission: 'finance' })
    if (g.error) return g.error
    documentId = String(body.document_id ?? '')
    force = body.force === true
    const supabase = createServiceRoleClient()
    const { data: doc } = await supabase
      .from('documents')
      .select('id, company_id, file_path, file_name, mime_type')
      .eq('id', documentId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!doc?.file_path) return NextResponse.json({ error: 'Nie znaleziono dokumentu' }, { status: 404 })
    if (doc.mime_type && doc.mime_type !== 'application/pdf') return NextResponse.json({ error: 'Informację podatkową odczytujemy z PDF' }, { status: 400 })
    if (!isSafeBlobPath(doc.file_path)) return NextResponse.json({ error: 'Nieprawidłowa ścieżka pliku' }, { status: 400 })
    try {
      const file = await get(doc.file_path, { access: 'private' })
      if (!file?.stream) return NextResponse.json({ error: 'Nie znaleziono pliku' }, { status: 404 })
      bytes = new Uint8Array(await new Response(file.stream).arrayBuffer())
    } catch {
      return NextResponse.json({ error: 'Nie udało się pobrać pliku' }, { status: 502 })
    }
    fileName = doc.file_name ?? 'dokument.pdf'
    return run(companyId, bytes, fileName, g.access.user.id, force, documentId)
  }

  const form = await request.formData().catch(() => null)
  if (!form) return NextResponse.json({ error: 'Wyślij plik PDF' }, { status: 400 })
  companyId = String(form.get('company_id') ?? '')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  const file = form.get('file')
  if (!(file instanceof File)) return NextResponse.json({ error: 'Brak pliku' }, { status: 400 })
  if (file.size > PDF_MAX_BYTES) return NextResponse.json({ error: 'PDF jest za duży (maks. 4 MB)' }, { status: 400 })
  bytes = new Uint8Array(await file.arrayBuffer())
  force = form.get('force') === '1'
  return run(companyId, bytes, file.name, g.access.user.id, force, null)
}

async function run(companyId: string, original: Uint8Array, fileName: string, userId: string, force: boolean, documentId: string | null) {
  // PDF z samą blokadą edycji (np. z wFirmy) otwiera się bez hasła – zdejmujemy blokadę, zamiast odrzucać plik
  const bytes = isEncryptedPdf(original) ? ((await openPdfWithoutPassword(original)) ?? original) : original
  const invalid = checkPdf(bytes)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const r = await importTaxInfoPdf({ companyId, bytes, fileName, userId, force, documentId })
  // Nowy plik, który nie jest informacją podatkową (np. faktura): przeglądarka dodaje go od razu do „Moje dokumenty”
  if (!r.ok && r.notTaxInfo && !documentId) return NextResponse.json({ error: r.error, other_document: true }, { status: 422 })
  if (!r.ok) return NextResponse.json({ error: r.error, info: r.info, mismatch: r.mismatch }, { status: r.status })
  return NextResponse.json({ ok: true, company: r.info.company, period: r.info.period, items: r.items, matched: r.matched, warnings: r.info.warnings, company_match: r.companyMatch })
}
