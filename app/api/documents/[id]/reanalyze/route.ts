import { apiError } from '@/lib/http/api-errors'
import { canImportTaxInfo } from '@/lib/tax/access'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, ownsRecord, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { analyzeDocument } from '@/lib/documents/analyze'
import { documentFileBytes, PURCHASE_DOC_TYPES } from '@/lib/documents/photo-purchase'
import { documentTypeFor, ingestHint } from '@/lib/documents/ingest'
import { contentMime } from '@/lib/files/mime'
import { importTaxInfoPdf, looksLikeTaxInfo } from '@/lib/tax/import'
import { importAccountantPayrollPdf } from '@/lib/hr/accountant-payroll-import'
import { looksLikePayroll } from '@/lib/hr/accountant-payroll'
import { moduleDisabledMessage } from '@/lib/modules/server'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

/** Rodzajów z osobnym formularzem albo osobnym importem AI nie zmienia. */
const KEEP_TYPES = ['note', 'cash_report', 'bank_statement', 'zus_transfer', 'tax_transfer']
const READABLE = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'application/xml']
/** Teksty odpowiedzi w języku wersji. */
const TXT = {
  noDoc: 'Документ не прив’язаний до компанії',
  notFound: 'Не знайдено',
  noFile: 'У цього документа немає файлу для читання',
  fetchFail: 'Не вдалося завантажити файл документа',
  saveFail: 'Не вдалося зберегти нове читання',
  recognized: 'Розпізнано',
  changed: 'Вид документа змінено.',
  payroll: 'Відомість зарплати / розрахунковий лист',
  tax: 'Податкова інформація: збережено суми до сплати',
  purchase: 'Рахунок потрапить у Рахунки → Закупівлі на опис (за хвилину).',
  sale: 'Чернетка рахунку продажу з’явиться в Рахунки → Продаж (за хвилину).',
}

const TYPE_LABELS: Record<string, string> = {
  cost_invoice: 'Рахунок витрат',
  sales_invoice: 'Рахунок продажу',
  receipt: 'Чек',
  policy: 'Поліс',
  contract: 'Договір',
  bank_statement: 'Банківська виписка',
  other: 'Інший документ',
  non_accounting: 'Не для обліку',
}

/**
 * POST /api/documents/:id/reanalyze – „⋯ → Przeanalizuj ponownie (AI)” w „Moje dokumenty” i „Wszystkie dokumenty”.
 * Czyta zapisany plik od nowa (rodzaj, czy dotyczy firmy, kwota, data, kontrahent), poprawia rodzaj dokumentu
 * i robi to, co przy dodawaniu: faktura kosztowa / paragon → Faktury → Zakupy, faktura sprzedaży → szkic,
 * lista płac / rachunki od księgowej → Kadry → Płace, informacja podatkowa → „Podatki do zapłaty”.
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('documents', id, { permission: 'documents', ownOnly: true, write: true })
  if (g.error) return g.error
  const companyId = g.companyId
  if (!companyId) return jsonError(400, TXT.noDoc)
  after(() => checkCompanyIfClosed(companyId))

  const supabase = createServiceRoleClient()
  const { data: doc } = await supabase.from('documents').select('*').eq('id', id).single()
  if (!doc || !ownsRecord(g.access, doc.uploaded_by)) return jsonError(404, TXT.notFound)
  if (!doc.file_path && !doc.file_url) return jsonError(400, TXT.noFile)

  const file = await documentFileBytes(doc)
  if (!file) return jsonError(502, TXT.fetchFail)
  const mime = contentMime(READABLE.includes(doc.mime_type ?? '') ? doc.mime_type : file.mime, file.bytes, READABLE)
  const name = String(doc.original_file_name || doc.file_name || 'dokument')

  const { data: company } = await supabase.from('companies').select('name, nip').eq('id', companyId).maybeSingle()
  const analysis = await analyzeDocument({
    file: { bytes: file.bytes, mime, name },
    company: { name: company?.name ?? '', nip: company?.nip ?? null },
    hint: [doc.file_name, doc.description, doc.counterparty],
    companyId,
    userId: g.access.user.id,
  })

  const linked = !!(doc.ksef_invoice_id || doc.sales_invoice_id || doc.duplicate_of)
  const prevType = String(doc.document_type || 'other')
  let nextType = prevType
  if (!linked && !KEEP_TYPES.includes(prevType) && analysis.kind) {
    nextType = documentTypeFor(analysis, ingestHint([doc.file_name, doc.description]))
    // Polisa przypięta już do „Moje polisy” zostaje polisą
    if (doc.insurance_policy_id && nextType !== 'policy') nextType = prevType
  }

  // Ręcznie potwierdzone „dotyczy firmy” zostaje; puste pola uzupełnia nowy odczyt
  const manualOk =
    doc.verification_status === 'ok' && String(doc.verification_note ?? '').startsWith('Potwierdzone ręcznie')
  const patch: Record<string, unknown> = {
    verification_status: manualOk ? 'ok' : analysis.verification,
    verification_note: manualOk ? doc.verification_note : analysis.note,
    ai_invoice_number: analysis.number ?? doc.ai_invoice_number ?? null,
    ai_issue_date: analysis.date ?? doc.ai_issue_date ?? null,
    ai_contractor_nip: analysis.counterpartyNip ?? doc.ai_contractor_nip ?? null,
    ai_contractor_name: analysis.counterparty ?? doc.ai_contractor_name ?? null,
    ai_gross_amount: analysis.amount ?? doc.ai_gross_amount ?? null,
    ai_currency: analysis.currency ?? doc.ai_currency ?? null,
    ai_confidence: analysis.confidence ?? doc.ai_confidence ?? null,
    updated_at: new Date().toISOString(),
  }
  if (doc.amount === null && analysis.amount !== null) {
    patch.amount = analysis.amount
    patch.currency = analysis.currency ?? doc.currency ?? null
  }
  if (!doc.doc_date && analysis.date) patch.doc_date = analysis.date
  if (!doc.counterparty && analysis.counterparty) patch.counterparty = analysis.counterparty
  if (!doc.tax_authority && analysis.authority) patch.tax_authority = analysis.authority
  if (nextType !== prevType) {
    patch.document_type = nextType
    patch.purchase_ai_error = null
  }

  const { data: saved, error } = await supabase.from('documents').update(patch).eq('id', id).select('*').single()
  if (error || !saved) return jsonError(500, TXT.saveFail)

  const kindLabel = analysis.kind === 'payroll' ? TXT.payroll : (TYPE_LABELS[nextType] ?? nextType)
  const messages: string[] = [`${TXT.recognized}: ${kindLabel}.`]
  if (nextType !== prevType) messages.push(TXT.changed)
  let warning: string | null = null
  let payroll: { list_id: string | null; label: string } | null = null
  const isPdf = mime === 'application/pdf'
  const perms = g.access.permissions

  // Informacja podatkowa od księgowej → „Podatki do zapłaty”
  let taxDone = false
  if (
    isPdf &&
    analysis.kind !== 'payroll' &&
    perms.includes('finance') &&
    canImportTaxInfo(g.access) &&
    looksLikeTaxInfo({
      mime,
      kind: analysis.kind,
      authority: analysis.authority,
      texts: [name, doc.file_name, doc.description],
    })
  ) {
    const r = await importTaxInfoPdf({
      companyId,
      bytes: file.bytes,
      fileName: name,
      userId: g.access.user.id,
      documentId: id,
    }).catch(() => null)
    if (r?.ok) {
      taxDone = true
      messages.push(`Informacja podatkowa: zapisano ${r.items.length} kwot do zapłaty.`)
    } else if (r && r.mismatch) warning = r.error
  }

  // Lista płac / lista rachunków / rachunek od księgowej → Kadry → Płace → „Listy wynagrodzeń”
  if (
    isPdf &&
    !taxDone &&
    !(PURCHASE_DOC_TYPES as readonly string[]).includes(nextType) &&
    nextType !== 'sales_invoice' &&
    (analysis.kind === 'payroll' || looksLikePayroll([name, doc.file_name, doc.description]))
  ) {
    const hrOff = await moduleDisabledMessage(companyId, 'hr')
    if (!perms.includes('hr'))
      warning = 'To lista płac lub rachunek. Zapisze ją w Kadrach osoba z dostępem do Kadr i płac.'
    else if (hrOff) warning = `To lista płac lub rachunek. ${hrOff}`
    else {
      const r = await importAccountantPayrollPdf({
        companyId,
        bytes: file.bytes,
        fileName: name,
        userId: g.access.user.id,
        documentId: id,
      }).catch(() => null)
      if (r?.ok) {
        payroll = { list_id: r.listId ?? null, label: r.kindLabel }
        messages.push(r.message)
      } else if (r && !r.notPayroll) warning = r.error
    }
  }

  // Nowy rodzaj: koszt / paragon → opis zakupu w Faktury → Zakupy, sprzedaż → szkic w Faktury → Sprzedaż (w tle)
  if (!linked && (PURCHASE_DOC_TYPES as readonly string[]).includes(nextType)) {
    after(async () => {
      const { promotePhotoPurchase } = await import('@/lib/documents/photo-purchase')
      await promotePhotoPurchase(id, { force: true }).catch(e =>
        console.error('[documents] ponowny odczyt – zakup', (e as Error).message),
      )
    })
    messages.push(TXT.purchase)
  } else if (!linked && nextType === 'sales_invoice') {
    after(async () => {
      const { draftPhotoSale } = await import('@/lib/documents/photo-review')
      await draftPhotoSale(id).catch(e => console.error('[documents] ponowny odczyt – sprzedaż', (e as Error).message))
    })
    messages.push(TXT.sale)
  }

  return NextResponse.json({
    success: true,
    document: saved,
    document_type: nextType,
    type_changed: nextType !== prevType,
    kind: analysis.kind ?? null,
    read_failed: !analysis.kind,
    note: analysis.note,
    payroll,
    warning,
    message: messages.join(' ') || null,
  })
}
