import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { get } from '@vercel/blob'
import { requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import { canImportTaxInfo } from '@/lib/tax/access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { checkPdf, PDF_MAX_BYTES } from '@/lib/bank/pdf'
import { importTaxInfoPdf } from '@/lib/tax/import'
import { importAccountantPayrollPdf } from '@/lib/hr/accountant-payroll-import'
import { readAccountantPayrollPdf } from '@/lib/hr/accountant-payroll-ai'
import { KIND_LABEL } from '@/lib/hr/accountant-payroll'
import { isSafeBlobPath } from '@/lib/storage/private-blob'
import { isEncryptedPdf, openPdfWithoutPassword } from '@/lib/documents/pdf-password'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const IMPORT_DENIED = 'Informację o zobowiązaniach wgrywa księgowa firmy, właściciel albo administrator.'

export const maxDuration = 300

/**
 * „Informacja o zobowiązaniach podatkowych” od księgowej w PDF → zobowiązania wysłane klientowi.
 *  - multipart: file, company_id, force? – nowy plik,
 *  - JSON { company_id, document_id, force? } – dokument już dodany w „Moje dokumenty”.
 * Rozpoznaje firmę, okres i kwoty, zamyka miesiąc („Podatki do zapłaty”), powiadamia o kwocie do zapłaty
 * i dopasowuje przelewy z wyciągu. Gdy dokument wygląda na inną firmę, nic nie zapisuje (409), chyba że force.
 * Lista płac, lista rachunków albo rachunek do umowy zlecenia / o dzieło od księgowej trafia do
 * Kadry → Płace → „Listy wynagrodzeń” (odpowiedź z `payroll`), zamiast błędu „to nie jest informacja podatkowa”.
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
    const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
    if (g.error) return g.error
    if (!canImportTaxInfo(g.access)) return NextResponse.json({ error: IMPORT_DENIED }, { status: 403 })
    documentId = String(body.document_id ?? '')
    force = body.force === true
    const supabase = createServiceRoleClient()
    const { data: doc } = await supabase
      .from('documents')
      .select('id, company_id, file_path, file_name, mime_type')
      .eq('id', documentId)
      .eq('company_id', companyId)
      .maybeSingle()
    if (!doc?.file_path) return apiError(404, 'document_not_found')
    if (doc.mime_type && doc.mime_type !== 'application/pdf')
      return NextResponse.json({ error: 'Informację podatkową odczytujemy z PDF' }, { status: 400 })
    if (!isSafeBlobPath(doc.file_path)) return apiError(400, 'file_path_invalid')
    try {
      const file = await get(doc.file_path, { access: 'private' })
      if (!file?.stream) return apiError(404, 'file_not_found')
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
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!canImportTaxInfo(g.access)) return NextResponse.json({ error: IMPORT_DENIED }, { status: 403 })
  const file = form.get('file')
  if (!(file instanceof File)) return apiError(400, 'file_missing')
  if (file.size > PDF_MAX_BYTES) return NextResponse.json({ error: 'PDF jest za duży (maks. 4 MB)' }, { status: 400 })
  bytes = new Uint8Array(await file.arrayBuffer())
  force = form.get('force') === '1'
  return run(companyId, bytes, file.name, g.access.user.id, force, null)
}

async function run(
  companyId: string,
  original: Uint8Array,
  fileName: string,
  userId: string,
  force: boolean,
  documentId: string | null,
) {
  // PDF z samą blokadą edycji (np. z wFirmy) otwiera się bez hasła – zdejmujemy blokadę, zamiast odrzucać plik
  const bytes = isEncryptedPdf(original) ? ((await openPdfWithoutPassword(original)) ?? original) : original
  const invalid = checkPdf(bytes)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const r = await importTaxInfoPdf({ companyId, bytes, fileName, userId, force, documentId })
  if (!r.ok && r.notTaxInfo) return payroll(companyId, bytes, fileName, userId, force, documentId, r.error)
  if (!r.ok) return NextResponse.json({ error: r.error, info: r.info, mismatch: r.mismatch }, { status: r.status })
  return NextResponse.json({
    ok: true,
    company: r.info.company,
    period: r.info.period,
    items: r.items,
    matched: r.matched,
    warnings: r.info.warnings,
    company_match: r.companyMatch,
  })
}

/** Nie informacja podatkowa: może lista płac / lista rachunków / rachunek – wtedy do Kadr → Płace. */
async function payroll(
  companyId: string,
  bytes: Uint8Array,
  fileName: string,
  userId: string,
  force: boolean,
  documentId: string | null,
  taxError: string,
) {
  let read
  try {
    read = await readAccountantPayrollPdf(bytes)
  } catch (e) {
    return NextResponse.json(
      { error: `Nie udało się odczytać PDF: ${safeErrorText((e as Error).message)}` },
      { status: 502 },
    )
  }
  if (read.isPayroll) {
    const hr = await requireCompanyAccess(companyId, { permission: 'hr', module: 'hr', write: true })
    if (hr.error) {
      return NextResponse.json(
        {
          error: `To ${KIND_LABEL[read.kind].toLowerCase()}, nie informacja podatkowa. Zapisze ją w Kadrach osoba z dostępem do Kadr (moduł Kadry musi być włączony).`,
        },
        { status: 403 },
      )
    }
  }
  const p = await importAccountantPayrollPdf({ companyId, bytes, fileName, userId, force, documentId, read })
  if (p.ok) {
    return NextResponse.json({
      ok: true,
      payroll: {
        kind: p.kind,
        label: p.kindLabel,
        list_id: p.listId,
        list_name: p.listName,
        period: p.period,
        people: p.people,
        new_employees: p.newEmployees,
        gross: p.gross,
        to_pay: p.toPay,
        already_included: p.alreadyIncluded,
      },
      message: p.message,
      warnings: p.warnings,
      items: [],
    })
  }
  if (p.mismatch) return NextResponse.json({ error: p.error, mismatch: true }, { status: 409 })
  if (p.notPayroll) {
    return NextResponse.json(
      {
        error: `${taxError}. Tu wgrywasz informację o podatkach i ZUS do zapłaty albo listę płac / rachunków. Inne dokumenty (faktury, umowy, pisma) dodaj w „Moje dokumenty”.`,
        // Nowy plik (nie z „Moje dokumenty”): przeglądarka dodaje go od razu do „Moje dokumenty” (faktura, umowa, pismo)
        other_document: !documentId,
      },
      { status: 422 },
    )
  }
  return NextResponse.json({ error: p.error }, { status: p.status })
}
