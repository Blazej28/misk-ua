import { tool } from 'ai'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import { todayInPoland } from '@/lib/insurance/reminders'
import { canView, isOwnOnlyRole } from '@/lib/team'
import { hrDocumentIdsHiddenFrom } from '@/lib/documents/hr-only'
import { withCompany } from '@/lib/company-link'
import { CM_T } from '@/lib/documents/company-move-texts'
import { E_INVOICE_SYSTEM, FLOW_CURRENCY, FLOW_STATUS_LABELS, purchaseInvoiceHref } from '@/lib/documents/flow-texts'
import { memberCompanies } from '@/lib/si-msk/tax-answer'
import { escapeData } from '@/lib/si-msk/scope'
import { normalizeName } from '@/lib/si-msk/purchases-core'
import {
  addDaysIso,
  DOC_SEARCH_WIDE_DAYS,
  describeItems,
  mergeItems,
  searchPeriod,
  selectItems,
  type DsCompany,
  type DsDocument,
  type DsItem,
  type DsPurchase,
  type DsTexts,
} from '@/lib/si-msk/doc-search-core'
import { allRows } from '@/lib/supabase/fetch-all'

type Row = Record<string, unknown>
const str = (v: unknown) => (typeof v === 'string' && v ? escapeData(v) : null)
const numOrNull = (v: unknown) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)

/** Identyfikator podatkowy w tekstach dla modelu (PL: NIP). */
const TAX_ID = 'ЄДРПОУ/РНОКПП'

const TEXTS: DsTexts = {
  eInvoice: E_INVOICE_SYSTEM || 'KSeF',
  currency: FLOW_CURRENCY,
  statusLabels: FLOW_STATUS_LABELS,
  movedNote: CM_T.movedNote,
  taxId: TAX_ID,
}

const PURCHASE_COLS =
  'id, company_id, origin, invoice_number, ksef_number, seller_name, seller_nip, issue_date, created_at, gross_amount, currency, payment_status, review_status, photo_review_status, booking_type, booked_at, category_id, notes, ai_description, document_id'
const DOC_COLS =
  'id, company_id, document_type, status, verification_status, verification_note, source, counterparty, ai_contractor_name, ai_contractor_nip, ai_invoice_number, amount, ai_gross_amount, currency, doc_date, created_at, ksef_invoice_id, sales_invoice_id, duplicate_of, purchase_ai_error, original_file_name, file_name, description'

/**
 * Firmy, w których osoba widzi dokumenty (tak samo jak menu „Moje dokumenty” i Zakupy).
 * Superadmin: tylko aktywna firma (nie przeszukujemy całej bazy).
 */
export async function searchableCompanies(
  userId: string,
  current: DsCompany,
  isSuperAdmin: boolean,
): Promise<(DsCompany & { hr: boolean })[]> {
  // „Pracownik” widzi w firmie tylko to, co sam dodał – takiej firmy tu nie przeszukujemy (całe Zakupy i dokumenty)
  const sees = (c: { role: string; permissions: readonly string[] }) =>
    !isOwnOnlyRole(c.role) && canView(c.role, [...c.permissions], 'documents')
  if (isSuperAdmin) {
    const own = await memberCompanies(userId, null, false).catch(() => [])
    const list = own.filter(sees).map(c => ({ id: c.id, name: c.name, hr: true }))
    return list.some(c => c.id === current.id) ? list : [{ ...current, hr: true }, ...list]
  }
  const all = await memberCompanies(userId, current, false)
  return all.filter(sees).map(c => ({ id: c.id, name: c.name, hr: c.permissions.includes('hr') }))
}

function toPurchase(r: Row, cats: Map<string, string>): DsPurchase {
  const desc = str(r.ai_description) ?? str(r.notes)
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    origin: str(r.origin),
    invoice_number: str(r.invoice_number),
    ksef_number: str(r.ksef_number),
    seller_name: str(r.seller_name),
    seller_nip: str(r.seller_nip),
    issue_date: str(r.issue_date),
    created_at: str(r.created_at),
    gross: numOrNull(r.gross_amount),
    currency: str(r.currency),
    payment_status: str(r.payment_status),
    review_status: str(r.review_status),
    photo_review_status: str(r.photo_review_status),
    booking_type: str(r.booking_type),
    booked_at: str(r.booked_at),
    category: r.category_id ? (cats.get(String(r.category_id)) ?? null) : null,
    description: desc,
    document_id: str(r.document_id),
  }
}

function toDoc(r: Row): DsDocument {
  return {
    id: String(r.id),
    company_id: String(r.company_id),
    document_type: str(r.document_type),
    status: str(r.status),
    verification_status: str(r.verification_status),
    verification_note: typeof r.verification_note === 'string' ? r.verification_note : null,
    source: str(r.source),
    counterparty: str(r.counterparty) ?? str(r.ai_contractor_name),
    contractor_nip: str(r.ai_contractor_nip),
    number: str(r.ai_invoice_number),
    amount: numOrNull(r.amount) ?? numOrNull(r.ai_gross_amount),
    currency: str(r.currency),
    doc_date: str(r.doc_date),
    created_at: str(r.created_at),
    ksef_invoice_id: str(r.ksef_invoice_id),
    sales_invoice_id: str(r.sales_invoice_id),
    duplicate_of: str(r.duplicate_of),
    purchase_ai_error: str(r.purchase_ai_error),
    file_name: str(r.original_file_name) ?? str(r.file_name),
    description: str(r.description),
  }
}

/** Pobiera zakupy i dokumenty firm z okresu (data wystawienia albo dodania). */
async function load(supabase: SupabaseClient, ids: string[], from: string, to: string): Promise<DsItem[]> {
  // Same daty (bez godzin – dwukropek psuje filtr „or”); dzień zapasu na strefę czasową, dokładnie filtruje selectItems
  const fromTs = addDaysIso(from, -1)
  const dayEnd = addDaysIso(to, 1)
  const [inv, docs, cats] = await Promise.all([
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(PURCHASE_COLS)
        .in('company_id', ids)
        .eq('subject_type', 'Subject2')
        .or(`and(issue_date.gte.${from},issue_date.lte.${to}),and(created_at.gte.${fromTs},created_at.lt.${dayEnd})`)
        .order('created_at', { ascending: false }),
    ),
    allRows(
      supabase
        .from('documents')
        .select(DOC_COLS)
        .in('company_id', ids)
        .or(`and(doc_date.gte.${from},doc_date.lte.${to}),and(created_at.gte.${fromTs},created_at.lt.${dayEnd})`)
        .order('created_at', { ascending: false }),
    ),
    allRows(supabase.from('invoice_categories').select('id, name').in('company_id', ids)),
  ])
  if (inv.error && docs.error) throw new Error(inv.error.message)
  const catMap = new Map(((cats.data ?? []) as Row[]).map(c => [String(c.id), escapeData(c.name)]))
  const purchases = ((inv.data ?? []) as Row[])
    .filter(r => r.review_status !== 'hidden')
    .map(r => toPurchase(r, catMap))
  const documents = ((docs.data ?? []) as Row[]).map(toDoc)
  // Zakup powiązany z dokumentem z okresu, ale sam spoza okresu (np. stara data wystawienia) – dociągamy go
  const have = new Set(purchases.map(p => p.id))
  const extra = [...new Set(documents.map(d => d.ksef_invoice_id).filter((x): x is string => !!x && !have.has(x)))]
  for (let i = 0; i < extra.length; i += 200) {
    const { data } = await supabase
      .from('ksef_imported_invoices')
      .select(PURCHASE_COLS)
      .in('id', extra.slice(i, i + 200))
      .in('company_id', ids)
    purchases.push(...((data ?? []) as Row[]).map(r => toPurchase(r, catMap)))
  }
  return mergeItems(purchases, documents)
}

export interface DocSearchQuery {
  fraza?: string | null
  firma?: string | null
  od?: string | null
  do?: string | null
}

export async function searchDocuments(
  supabase: SupabaseClient,
  o: { userId: string; companyId: string; isSuperAdmin: boolean },
  q: DocSearchQuery,
  now = new Date(),
): Promise<string> {
  const { data: cur } = await supabase.from('companies').select('id, name').eq('id', o.companyId).maybeSingle()
  const current = { id: o.companyId, name: String(cur?.name ?? 'Firma') }
  const companies = (await searchableCompanies(o.userId, current, o.isSuperAdmin)).map(c => ({
    id: c.id,
    name: escapeData(c.name),
    hr: c.hr,
  }))
  if (!companies.length) return 'Ta osoba nie ma dostępu do dokumentów w żadnej firmie.'
  let searched = companies
  if (q.firma?.trim()) {
    const f = normalizeName(q.firma)
    const hit = companies.filter(c => normalizeName(c.name).includes(f))
    if (!hit.length)
      return `Nie ma firmy pasującej do „${escapeData(q.firma)}”. Firmy tej osoby: ${companies.map(c => c.name).join(', ')}.`
    searched = hit
  }
  const query = q.fraza?.trim().slice(0, 100) || null
  const today = todayInPoland(now)
  let period = searchPeriod(q.od, q.do, today)
  const ids = searched.map(c => c.id)
  // Listy płac i akta tylko z Kadrami, tak samo jak w „Moje dokumenty”
  const hidden = new Set(
    (await Promise.all(searched.filter(c => !c.hr).map(c => hrDocumentIdsHiddenFrom(o.userId, c.id)))).flatMap(s => [
      ...s,
    ]),
  )
  const link = (it: DsItem) =>
    withCompany(
      it.purchase && it.purchase.photo_review_status !== 'pending'
        ? purchaseInvoiceHref(it.purchase.id)
        : it.doc
          ? `/client/documents?doc=${it.doc.id}`
          : '/invoices?tab=purchases',
      it.company_id,
    )

  const find = async (from: string, to: string) =>
    (await load(supabase, ids, from, to)).filter(it => !it.doc || !hidden.has(it.doc.id))
  let all = await find(period.from, period.to)
  let res = selectItems(all, { query, ...period })
  let widened = false
  // Fraza bez dat i nic w ostatnich miesiącach: szukamy jeszcze w 2 latach, zamiast odpowiadać „nie ma”
  if (!res.total && query && !q.od && !q.do) {
    period = searchPeriod(null, null, today, DOC_SEARCH_WIDE_DAYS)
    all = await find(period.from, period.to)
    res = selectItems(all, { query, ...period })
    widened = true
  }
  return describeItems(
    res,
    { query: query ? escapeData(query) : null, ...period, companies, searched, widened, link },
    TEXTS,
  )
}

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .nullable()

/**
 * Narzędzie MiSKi „szukaj_dokumentow”: aktualny stan Zakupów i Moich dokumentów we wszystkich firmach osoby
 * (tylko tych, w których ma dostęp do dokumentów). Osoba i firma zawsze z sesji, nie od modelu.
 */
export function docSearchTool(
  supabase: SupabaseClient,
  o: { userId: string; companyId: string; isSuperAdmin: boolean },
  missing: string[],
) {
  return tool({
    description:
      'Sprawdza AKTUALNY stan bazy: czy dokument / faktura / paragon / zakup jest w aplikacji, w której firmie, gdzie (Faktury → Zakupy i miesiąc, ' +
      'szkic do zatwierdzenia w kafelku „Faktury i paragony ze zdjęć”, Moje dokumenty), z jakim statusem, kategorią, opisem z odczytu i linkiem. ' +
      'Przeszukuje WSZYSTKIE firmy tej osoby naraz oraz wszystkie źródła: e-faktury, zdjęcia i paragony z WhatsAppa, e-mail, pliki dodane w aplikacji, także przeniesione między firmami. ' +
      'Użyj przy pytaniach „czy paragon z X jest w zakupach”, „gdzie trafiła faktura z Y”, „czy przeniesienie się udało”, „co dodałem w tym tygodniu”, „czy doszła faktura za Z”.',
    inputSchema: z.object({
      fraza: z
        .string()
        .max(100)
        .optional()
        .nullable()
        .describe(
          'Nazwa sprzedawcy / kontrahenta (np. „kaufland”), numer dokumentu, NIP albo kwota (np. „90,39”). Puste = wszystkie najnowsze.',
        ),
      firma: z
        .string()
        .max(100)
        .optional()
        .nullable()
        .describe('Fragment nazwy jednej z firm tej osoby, gdy pyta tylko o nią. Puste = wszystkie jej firmy.'),
      od: dateSchema.describe(
        'Pierwszy dzień (data wystawienia ALBO dodania), RRRR-MM-DD. Puste = ostatnie 4 miesiące. Nie zawężaj sam do ostatniego tygodnia.',
      ),
      do: dateSchema.describe('Ostatni dzień, RRRR-MM-DD. Puste = dziś.'),
    }),
    execute: async input => {
      try {
        return await searchDocuments(supabase, o, input)
      } catch (e) {
        missing.push(`Szukanie dokumentów: ${(e as Error)?.message?.slice(0, 120) ?? 'błąd'}`)
        return 'brak danych – nie udało się przeszukać dokumentów'
      }
    },
  })
}
