import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { readCarSplit, splitVat } from '@/lib/vehicles/car-split'
import { monthRange } from '@/lib/months'
import { round2 } from '@/lib/utils'
import type { IncomeTaxRule } from './tax'
import type { PitParams } from '@/lib/pit/params'
import {
  deductionShare,
  monthlyAdvances,
  vatDeductDay,
  vatOutputDay,
  type AdvanceRow,
  type MonthFigures,
  type PurchaseDates,
  type TaxDateBasis,
} from './tax-dates'

/**
 * Szacunki VAT i CIT na pulpicie dopasowane do rozliczeń, które księgowa już przysłała (tax_obligations):
 * - data VAT należnego (sprzedaż / wystawienie) – ta, która w poprzednich miesiącach dała kwotę księgowej,
 * - wypłaty bez listy płac w programie – ze składek ZUS za miesiąc, którego dotyczą,
 * - zaliczka CIT – od ostatniego miesiąca rozliczonego przez księgową, a nie od stycznia.
 */

const num = (v: unknown) => Number(v) || 0

export interface VatCheck {
  /** VAT do zapłaty od księgowej */
  accountant: number
  sale: number
  issue: number
}

/**
 * Data VAT należnego na podstawie miesięcy, za które jest kwota od księgowej. Ustawienie firmy zmieniamy tylko przy
 * wyraźnej przewadze: co najmniej 2 miesiące i łączna różnica najwyżej w połowie taka jak przy dacie z ustawienia.
 */
export function chooseVatBasis(setting: TaxDateBasis, checks: VatCheck[]): TaxDateBasis {
  if (checks.length < 2) return setting
  const other: TaxDateBasis = setting === 'sale' ? 'issue' : 'sale'
  const diff = (b: TaxDateBasis) => checks.reduce((s, c) => s + Math.abs(c[b] - c.accountant), 0)
  const total = checks.reduce((s, c) => s + Math.abs(c.accountant), 0)
  const now = diff(setting)
  // Drobna różnica nie świadczy o innej dacie
  return now > total * 0.1 && diff(other) <= now / 2 ? other : setting
}

/** Koszt wypłat (brutto + składki pracodawcy) na 1 zł składek ZUS przy umowie o pracę: 1,2048 / 0,4195. */
export const PAYROLL_PER_ZUS = 2.87

/** Ile firma wydaje na wypłaty na 1 zł ZUS – z jej list płac; bez list albo przy dziwnym wyniku stawka typowa. */
export function payrollPerZus(lists: { month: string; cost: number }[], zus: Map<string, number>): number {
  let cost = 0
  let paid = 0
  for (const m of new Set(lists.map(l => l.month))) {
    const z = zus.get(m) ?? 0
    if (z <= 0) continue
    cost += lists.filter(l => l.month === m).reduce((s, l) => s + l.cost, 0)
    paid += z
  }
  const ratio = paid > 0 ? cost / paid : 0
  return ratio >= 2 && ratio <= 6 ? ratio : PAYROLL_PER_ZUS
}

export const prevMonth = (m: string) => {
  const y = Number(m.slice(0, 4))
  const n = Number(m.slice(5, 7))
  return n === 1 ? `${y - 1}-12` : `${y}-${String(n - 1).padStart(2, '0')}`
}

/**
 * Wypłaty z miesięcy bez listy płac (indeks 0 = styczeń). Lista liczy się w miesiącu wypłaty, więc w listopadzie
 * bierzemy ZUS za październik.
 */
export function missingPayroll(
  month: string,
  zus: Map<string, number>,
  lists: { month: string; paidIn: string; cost: number }[],
): number[] {
  const ratio = payrollPerZus(lists, zus)
  const paid = new Set(lists.map(l => l.paidIn))
  return Array.from({ length: Number(month.slice(5, 7)) }, (_, i) => {
    const m = `${month.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
    return paid.has(m) ? 0 : round2(Math.max(0, zus.get(prevMonth(m)) ?? 0) * ratio)
  })
}

/**
 * Zaliczka za ostatni miesiąc z `figures`. Zaliczka CIT od księgowej za miesiąc k (indeks od 0) oznacza, że dochód do
 * końca k jest już opodatkowany, więc dalej liczymy tylko dochód po nim – braki dokumentów z początku roku nie psują wyniku.
 */
export function advanceAfter(
  rule: IncomeTaxRule,
  figures: MonthFigures[],
  pit: PitParams | null,
  settled: number | null,
): AdvanceRow {
  const start = settled == null || rule.taxType !== 'CIT' || rule.base !== 'income' ? 0 : settled + 1
  const rows = monthlyAdvances(rule, figures.slice(start), pit)
  return rows[rows.length - 1]
}

/** Kwoty od księgowej potrzebne do dopasowania; `null` = błąd odczytu (wtedy zostaje zwykły szacunek). */
export async function loadAccountantAmounts(companyId: string, month: string) {
  const year = Number(month.slice(0, 4))
  const { data, error } = await createServiceRoleClient()
    .from('tax_obligations')
    .select('month, tax_type, amount, source')
    .eq('company_id', companyId)
    .in('tax_type', ['VAT', 'CIT', 'ZUS'])
    .not('sent_at', 'is', null)
    .gt('amount', 0)
    .gte('month', `${year - 1}-12`)
    .limit(500)
  if (error) return null
  const rows = data ?? []
  const zus = new Map<string, number>()
  for (const r of rows) if (r.tax_type === 'ZUS') zus.set(r.month, (zus.get(r.month) ?? 0) + num(r.amount))
  const cit = rows.filter(r => r.tax_type === 'CIT')
  const settledMonth = cit
    .map(r => String(r.month))
    .filter(m => m.slice(0, 4) === String(year) && m < month)
    .sort()
    .pop()
  const vat = new Map<string, number>()
  // Kwota odtworzona z przelewów bywa ratą albo wpłatą na zaległość, więc do porównania się nie nadaje
  for (const r of rows)
    if (r.tax_type === 'VAT' && r.source !== 'bank') vat.set(r.month, (vat.get(r.month) ?? 0) + num(r.amount))
  const own = cit.filter(r => r.month === month)
  return {
    zus,
    vat,
    settled: settledMonth ? Number(settledMonth.slice(5, 7)) - 1 : null,
    citThisMonth: own.length ? round2(own.reduce((s, r) => s + num(r.amount), 0)) : null,
  }
}

/** VAT firmy w miesiącach z kwotą od księgowej (najwyżej 3 ostatnie, bez oglądanego), policzony obiema datami. */
export async function vatBasisFor(
  companyId: string,
  month: string,
  setting: TaxDateBasis,
  accountant: Map<string, number>,
  ksefSale: boolean,
): Promise<TaxDateBasis> {
  const months = [...accountant.keys()]
    .filter(m => m !== month)
    .sort()
    .slice(-3)
  if (months.length < 2 || !ksefSale) return setting
  const supabase = createServiceRoleClient()
  const from = monthRange(months[0]).from
  const to = monthRange(months[months.length - 1]).to
  type Sale = { id: string; issue_date: string; sale_date: string | null; ksef_number: string | null; vat: number }
  type Buy = PurchaseDates & { vat_deduction: string | null; car_split?: unknown } & Record<string, unknown>
  const [own, ksef, buys] = await Promise.all([
    fetchAll<Record<string, unknown>>((a, b) =>
      supabase
        .from('sales_invoices')
        .select('id, issue_date, sale_date, vat_total, vat_pln, ksef_number')
        .eq('company_id', companyId)
        .eq('status', 'issued')
        .neq('kind', 'PRO')
        .or(saleOrIssueFilter(from, to))
        .order('id')
        .range(a, b),
    ),
    fetchAll<Record<string, unknown>>((a, b) =>
      supabase
        .from('ksef_imported_invoices')
        .select('id, issue_date, sale_date, vat_amount, vat_pln, ksef_number')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .neq('review_status', 'hidden')
        .or(saleOrIssueFilter(from, to))
        .order('id')
        .range(a, b),
    ),
    fetchAll<Buy>(
      (a, b) =>
        supabase
          .from('ksef_imported_invoices')
          .select(
            'id, origin, issue_date, sale_date, acquisition_date, invoicing_date, imported_at, created_at, booking_type, booking_date, vat_deduction, car_split, net_amount, net_pln, vat_amount, vat_pln',
          )
          .eq('company_id', companyId)
          .eq('subject_type', 'Subject2')
          .not('review_status', 'in', '(hidden,rejected)')
          .is('private_status', null)
          .gte('issue_date', `${prevMonth(prevMonth(prevMonth(months[0])))}-01`)
          .lte('issue_date', to)
          .order('id')
          .range(a, b) as unknown as PromiseLike<{ data: Buy[] | null; error: null }>,
    ),
  ])
  const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
  const sales: Sale[] = [...own, ...ksef.filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))].map(r => ({
    ...(r as unknown as Sale),
    vat: num(r.vat_pln ?? r.vat_total ?? r.vat_amount),
  }))
  const checks = months.map(m => {
    const input = buys.filter(p => vatDeductDay(p).slice(0, 7) === m).reduce((s, p) => s + deductibleVat(p), 0)
    const output = (b: TaxDateBasis) =>
      sales.filter(r => vatOutputDay(r, b).slice(0, 7) === m).reduce((s, r) => s + r.vat, 0)
    return { accountant: accountant.get(m)!, sale: output('sale') - input, issue: output('issue') - input }
  })
  return chooseVatBasis(setting, checks)
}

/** VAT naliczony z faktury zakupowej po odliczeniach (pojazd mieszany, podział na auta). */
export function deductibleVat(p: {
  vat_deduction?: string | null
  car_split?: unknown
  net_amount?: unknown
  net_pln?: unknown
  vat_amount?: unknown
  vat_pln?: unknown
}): number {
  const vat = num(p.vat_pln ?? p.vat_amount)
  const split = readCarSplit(p.car_split)
  return split && vat ? splitVat(split, num(p.net_pln ?? p.net_amount), vat).vat : vat * deductionShare(p.vat_deduction)
}
