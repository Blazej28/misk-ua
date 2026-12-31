import { loadAssets, monthlyDepreciation } from '@/lib/assets/server'
import { loadCashReports } from '@/lib/cash-register/server'
import { loadPayrollCosts } from '@/lib/hr/payroll-cost'
import { advancesValue } from '@/lib/invoicing/advances-core'
import { paidOrders } from '@/lib/invoicing/delivered-orders'
import { receiptWaits, restoredDocuments } from '@/lib/kpir/receipt'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows, fetchAll } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'
import { manualRevenueDates, revenueWindow } from './revenue-window'
import { taxCost } from './tax-cost'
import { costDay, revenueDay, type MonthFigures, type PurchaseDates, type RevenueDates } from './tax-dates'

/**
 * Przychody i koszty podatkowe firmy miesiąc po miesiącu od stycznia – z dokumentów, bez ksiąg. Jedno wyliczenie dla
 * pulpitu właściciela i Rozliczenia miesiąca, żeby oba pokazywały tę samą zaliczkę narastająco (art. 25 ust. 1 CIT).
 * Zaliczka na poczet dostawy nie jest przychodem (całe zamówienie liczy faktura końcowa), środek trwały kosztuje
 * dopiero przez amortyzację, wydatek niepodatkowy nie kosztuje wcale.
 */

export type YearPurchase = PurchaseDates & {
  id: string
  invoice_number: string | null
  issue_date: string
  vat_deduction: string | null
  /** Podział na auta (lib/vehicles/car-split.ts) */
  car_split?: unknown
  kpir_category: string | null
  seller_name: string | null
  net_amount: number | null
  vat_amount: number | null
  gross_amount: number | null
  net_pln: number | null
  vat_pln: number | null
  gross_pln: number | null
  currency: string | null
  payment_status: string | null
}

export interface IncomeYear {
  /** indeks 0 = styczeń, ostatni = `month` */
  figures: MonthFigures[]
  /** zakupy od `purchasesFrom` do końca miesiąca (także spoza roku – do VAT naliczonego) */
  purchases: YearPurchase[]
  /** koszt wypłat z list płac wg miesięcy: `month` – za który, `paidIn` – kiedy wypłacona */
  payroll: { month: string; paidIn: string; cost: number }[]
}

interface Opts {
  vatPayer: boolean
  /** kolumna sale_date w fakturach z KSeF (migracja 169) */
  ksefSale: boolean
  /** od kiedy pobrać zakupy, gdy wcześniej niż od 1 stycznia */
  purchasesFrom?: string
  /** dokumenty spoza KSeF z odczytanymi kwotami (paragony, faktury papierowe) */
  documents?: boolean
  /** tylko zakupy zaksięgowane jako koszt; inaczej także te, które czekają na zaksięgowanie */
  bookedOnly?: boolean
  /** płace z list płac (tylko dla osób z dostępem do finansów) */
  payroll?: boolean
}

const num = (v: unknown) => Number(v) || 0

export async function loadIncomeYear(companyId: string, month: string, o: Opts): Promise<IncomeYear> {
  const supabase = createServiceRoleClient()
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const yearStart = `${year}-01-01`
  const to = `${month}-${String(new Date(Date.UTC(year, m, 0)).getUTCDate()).padStart(2, '0')}`
  const purchasesFrom = o.purchasesFrom && o.purchasesFrom < yearStart ? o.purchasesFrom : yearStart
  const ksefCols: string = o.ksefSale
    ? 'id, invoice_type, issue_date, sale_date, net_amount, gross_amount, net_pln, gross_pln, ksef_number'
    : 'id, invoice_type, issue_date, net_amount, gross_amount, net_pln, gross_pln, ksef_number'
  const purchaseCols: string = `id, invoice_number, issue_date, ${o.ksefSale ? 'sale_date, ' : ''}acquisition_date, invoicing_date, imported_at, created_at, booking_type, booking_date, vat_deduction, car_split, kpir_category, origin, seller_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status`

  const manual = await manualRevenueDates(companyId)
  const manualDay = new Map(manual.map(x => [x.key, x.date]))
  const [own, ksef, purchases, cash, docs, payroll, depreciation] = await Promise.all([
    fetchAll((a, b) =>
      supabase
        .from('sales_invoices')
        .select(
          'id, kind, issue_date, sale_date, currency, exchange_rate, net_total, net_pln, gross_total, gross_pln, ksef_number, advance_invoices, corrected_issue_date, correction_reason',
        )
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .or(revenueWindow('sale', manual, { from: yearStart, to }))
        .order('id')
        .range(a, b),
    ),
    fetchAll<Record<string, unknown>>(
      (a, b) =>
        supabase
          .from('ksef_imported_invoices')
          .select(ksefCols)
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject1')
          .not('review_status', 'in', '(hidden,rejected)')
          .or(revenueWindow('ksefs', manual, { from: yearStart, to, saleDate: o.ksefSale }))
          .order('id')
          .range(a, b) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: null }>,
    ),
    fetchAll<YearPurchase>(
      (a, b) =>
        supabase
          .from('ksef_imported_invoices')
          .select(purchaseCols)
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .not('review_status', 'in', '(hidden,rejected)')
          .is('private_status', null)
          .or(
            `and(issue_date.gte.${purchasesFrom},issue_date.lte.${to}),and(booking_date.gte.${purchasesFrom},booking_date.lte.${to})`,
          )
          .order('id')
          .range(a, b) as unknown as PromiseLike<{ data: YearPurchase[] | null; error: null }>,
    ),
    loadCashReports(companyId, { fromMonth: `${year}-01`, toMonth: month })
      .then(r => r.reports)
      .catch(() => []),
    o.documents ? loadDocuments(companyId, year, to) : Promise.resolve([]),
    o.payroll ? loadPayrollCosts(companyId, yearStart, to) : Promise.resolve([]),
    loadAssets(companyId).then(r => monthlyDepreciation(r.assets, year)),
  ])

  const figures: MonthFigures[] = Array.from({ length: m }, () => ({ revenue: 0, costs: 0 }))
  const add = (day: string | null | undefined, k: keyof MonthFigures, v: number) => {
    const d = String(day ?? '')
    if (d.slice(0, 4) === String(year) && d.slice(0, 7) <= month) figures[Number(d.slice(5, 7)) - 1][k] += v
  }

  const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
  for (const r of own) {
    if (r.kind === 'ZAL' || r.kind === 'KOR_ZAL') continue
    const rate = r.currency && r.currency !== 'UAH' ? num(r.exchange_rate) || 1 : 1
    const advances = r.kind === 'ROZ' ? advancesValue(r.advance_invoices, o.vatPayer) * rate : 0
    const value = o.vatPayer ? num(r.net_pln ?? r.net_total) : num(r.gross_pln ?? r.gross_total)
    add(revenueDay(r, manualDay.get(`sale:${r.id}`)), 'revenue', value + advances)
  }
  for (const x of await paidOrders(companyId, o.vatPayer)) add(x.date, 'revenue', x.revenuePln ?? 0)
  for (const r of ksef) {
    if (r.ksef_number && ownKsef.has(r.ksef_number as string)) continue
    add(
      revenueDay({ ...(r as RevenueDates), kind: r.invoice_type as string | null }, manualDay.get(`ksefs:${r.id}`)),
      'revenue',
      o.vatPayer ? num(r.net_pln ?? r.net_amount) : num(r.gross_pln ?? r.gross_amount),
    )
  }
  for (const c of cash) add(`${c.period_month}-01`, 'revenue', num(o.vatPayer ? c.net_total : c.gross_total))
  for (const p of purchases) {
    if (o.bookedOnly && p.booking_type !== 'cost') continue
    add(
      costDay(p),
      'costs',
      taxCost(
        {
          net: num(p.net_pln ?? p.net_amount),
          vat: num(p.vat_pln ?? p.vat_amount),
          category: p.kpir_category,
          deduction: p.vat_deduction,
          split: p.car_split,
        },
        o.vatPayer,
      ),
    )
  }
  for (const d of docs) {
    const value = o.vatPayer && !d.receipt ? d.net : (d.gross ?? d.net)
    if (value != null) add(d.day, d.sale ? 'revenue' : 'costs', value)
  }
  for (const p of payroll) add(p.date, 'costs', p.amount)
  for (const [k, d] of Object.entries(depreciation))
    add(`${year}-${String(k).padStart(2, '0')}-01`, 'costs', num(d.taxCost))

  return {
    figures: figures.map(f => ({ revenue: round2(f.revenue), costs: round2(f.costs) })),
    purchases,
    payroll: payroll.map(p => ({ month: p.period, paidIn: p.date.slice(0, 7), cost: p.amount })),
  }
}

/** Dokumenty spoza KSeF; zdjęcie faktury, która jest już w Zakupach albo Sprzedaży, i dubel liczą się tylko raz. */
async function loadDocuments(companyId: string, year: number, to: string) {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('documents')
      .select('id, document_type, month, doc_date, ai_net_amount, ai_gross_amount, amount')
      .eq('company_id', companyId)
      .in('document_type', ['invoice', 'cost_invoice', 'receipt', 'sales_invoice'])
      .is('related_invoice_id', null)
      .is('duplicate_of', null)
      .is('ksef_invoice_id', null)
      .is('sales_invoice_id', null)
      .or(
        `and(month.gte.${year}-01,month.lte.${to.slice(0, 7)}),and(month.is.null,doc_date.gte.${year}-01-01,doc_date.lte.${to})`,
      ),
  )
  if (error) throw new Error(error.message)
  const rows = data ?? []
  const restored = rows.some(d => d.document_type === 'receipt')
    ? await restoredDocuments(companyId)
    : new Set<string>()
  // Paragon czeka na decyzję (jak w KPiR), a przywrócony jest kosztem w kwocie brutto
  const counted = rows.filter(
    d => !receiptWaits(d.document_type, d.doc_date || (d.month ? `${d.month}-01` : null)) || restored.has(String(d.id)),
  )
  return counted.map(d => ({
    receipt: d.document_type === 'receipt',
    day: d.month ? `${d.month}-01` : (d.doc_date as string | null),
    sale: d.document_type === 'sales_invoice',
    net: d.ai_net_amount == null ? null : num(d.ai_net_amount),
    gross: d.ai_gross_amount == null ? (d.amount == null ? null : num(d.amount)) : num(d.ai_gross_amount),
  }))
}
