import { apiError } from '@/lib/http/api-errors'
import { incomeTaxRule } from '@/lib/closing/tax'
import { vatDeductDay, vatOutputDay, type TaxDateBasis } from '@/lib/closing/tax-dates'
import {
  advanceAfter,
  deductibleVat,
  loadAccountantAmounts,
  missingPayroll,
  vatBasisFor,
} from '@/lib/closing/accountant-match'
import { loadIncomeYear } from '@/lib/closing/income-year'
import { loadCashReports } from '@/lib/cash-register/server'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { sumCashReports } from '@/lib/cash-register/core'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { monthRange } from '@/lib/months'
import { confirmMonthComplete } from '@/lib/client/month-confirm'
import { inIssuePeriod, inSalePeriod, saleDay, saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { pitParams } from '@/lib/pit/params'
import { ksefHasSaleDate } from '@/lib/invoicing/sale-date-column'
import type { PayrollEstimate } from '@/lib/hr/payroll-estimate'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { withEffectiveDue } from '@/lib/tax/due-dates'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET /api/client/month-summary?company_id=…&month=YYYY-MM
 * Podsumowanie miesiąca dla pulpitu klienta: checklista dokumentów, podatki do zapłaty
 * i faktury (sprzedaż z aplikacji, zakupy z KSeF) z tego miesiąca.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const month = sp.get('month') ?? ''
  const g = await requireCompanyAccess(companyId, { view: 'accounting' })
  if (g.error) return g.error
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_month')
  // Każda część pulpitu tylko dla osób z dostępem do jej obszaru
  const role = g.access.isSuperAdmin ? 'company_owner' : g.access.role
  const access = {
    invoices: canView(role, g.access.permissions, 'invoices'),
    documents: canView(role, g.access.permissions, 'documents'),
    finance: canView(role, g.access.permissions, 'finance'),
  }

  const supabase = createServiceRoleClient()
  const { from, to } = monthRange(month)

  // Zapytania niezależne od siebie idą naraz (wcześniej po kolei); kursy walut uzupełniamy przed odczytem faktur
  const [, ksefSale, jpkRes, coRes, dueRes, cashReports] = await Promise.all([
    ensureKsefExchangeRatesQuietly(companyId),
    // Bez migracji 169 (kolumna sale_date) faktury z KSeF liczymy wg daty wystawienia
    ksefHasSaleDate(supabase),
    supabase.from('invoice_settings').select('jpk_tax_basis').eq('company_id', companyId!).maybeSingle(),
    access.invoices && access.documents
      ? supabase.from('companies').select('tax_form, ryczalt_rate, vat_payer').eq('id', companyId!).maybeSingle()
      : Promise.resolve({ data: null }),
    // „Do zapłaty”: wszystkie wysłane przez księgową, jeszcze nie zapłacone w całości (z każdego okresu)
    access.finance
      ? Promise.all([
          supabase
            .from('tax_obligations')
            .select('id, month, tax_type, amount, paid_amount, due_date, status, account_number, notes, client_paid_at')
            .eq('company_id', companyId!)
            .not('sent_at', 'is', null)
            .neq('status', 'paid')
            .gt('amount', 0)
            .order('due_date', { ascending: true })
            .limit(50),
          // Szacunek składek i podatku z list płac liczy polskie stawki – w UA wyłączony do czasu silnika ПДФО / ВЗ / ЄСВ
          Promise.resolve([] as PayrollEstimate[]),
        ])
      : Promise.resolve(null),
    // Sprzedaż z kasy fiskalnej (raporty za ten miesiąc) liczy się do sprzedaży miesiąca
    access.invoices
      ? loadCashReports(companyId!, { fromMonth: month, toMonth: month })
          .then(r => r.reports)
          .catch(() => [])
      : Promise.resolve([]),
  ])
  const [checklistRes, taxesRes, salesRes, purchasesRes, ksefSalesRes] = await Promise.all([
    supabase
      .from('monthly_checklists')
      .select('id, month, month_status, client_confirmed_complete, client_confirmed_at')
      .eq('company_id', companyId!)
      .eq('month', month)
      .maybeSingle(),
    allRows(
      supabase
        .from('tax_obligations')
        .select('id, tax_type, amount, due_date, status, paid_amount, notes, account_number')
        .eq('company_id', companyId!)
        .eq('month', month)
        .not('sent_at', 'is', null)
        .order('due_date', { ascending: true }),
    ),
    // Sumy miesiąca liczymy ze wszystkich faktur (stronami); skracamy dopiero listy do pokazania
    allRows(
      supabase
        .from('sales_invoices')
        .select(
          'id, number, status, issue_date, sale_date, buyer_name, net_total, vat_total, gross_total, net_pln, vat_pln, gross_pln, currency, ksef_status, ksef_number, payment_status',
        )
        .eq('company_id', companyId!)
        // Sprzedaż miesiąca wg daty sprzedaży, VAT wg daty wystawienia – pobieramy oba okresy
        .or(saleOrIssueFilter(from, to))
        .neq('status', 'cancelled')
        .neq('kind', 'PRO')
        .order('issue_date', { ascending: false }),
    ),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, issue_date, seller_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, origin, payment_status',
        )
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject2')
        // Wszystkie zakupy (KSeF, zdjęcia, e-mail) jak w Faktury → Zakupy: bez ukrytych i odrzuconych
        .not('review_status', 'in', '(hidden,rejected)')
        // Prywatne zakupy (do zwrotu firmie) nie są kosztem firmy
        .is('private_status', null)
        .gte('issue_date', from)
        .lte('issue_date', to)
        .order('issue_date', { ascending: false }),
    ),
    // Sprzedaż wystawiona poza aplikacją i pobrana z KSeF
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(
          (ksefSale
            ? 'id, ksef_number, invoice_number, issue_date, sale_date, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status'
            : 'id, ksef_number, invoice_number, issue_date, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status') as 'id, ksef_number, invoice_number, issue_date, sale_date, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status',
        )
        .eq('company_id', companyId!)
        .eq('subject_type', 'Subject1')
        .neq('review_status', 'hidden')
        .or(saleOrIssueFilter(from, to, ksefSale))
        .order('issue_date', { ascending: false }),
    ),
  ])

  // Awaria źródła to błąd, a nie „0 zł” i „nic do zapłaty” (UX-02)
  const failed =
    checklistRes.error ??
    (access.finance ? (dueRes?.[0].error ?? taxesRes.error) : null) ??
    (access.invoices ? (salesRes.error ?? ksefSalesRes.error) : null) ??
    (access.documents ? purchasesRes.error : null)
  if (failed) {
    console.error('[client/month-summary]', failed.code)
    return NextResponse.json({ error: 'Nie udało się wczytać danych miesiąca. Odśwież stronę.' }, { status: 503 })
  }

  let due: unknown[] = []
  let estimates: PayrollEstimate[] = []
  if (dueRes) {
    const [{ data: dueRows }, est] = dueRes
    due = withEffectiveDue(dueRows).filter(r => Number(r.amount) - Number(r.paid_amount || 0) > 0.005)
    estimates = est
  }

  const checklist = checklistRes.data ?? null
  // Pozycje checklisty pobieramy równolegle z danymi do zaliczki na podatek (niżej)
  const itemsP: PromiseLike<{ id: string; name: string; category: string; status: string }[]> = checklist
    ? supabase
        .from('checklist_items')
        .select('id, name, category, status')
        .eq('checklist_id', checklist.id)
        .order('category', { ascending: true })
        .then(({ data }) => data ?? [])
    : Promise.resolve([])

  const own = salesRes.data ?? []
  const ownKsef = new Set(own.map(r => r.ksef_number).filter(Boolean))
  const allSales = [
    ...own.map(r => ({
      id: r.id,
      number: r.number,
      status: r.status,
      issue_date: r.issue_date,
      sale_date: saleDay(r),
      buyer_name: r.buyer_name,
      net_total: Number(r.net_total) || 0,
      vat_total: Number(r.vat_total) || 0,
      gross_total: Number(r.gross_total) || 0,
      net_pln: Number(r.net_pln ?? r.net_total) || 0,
      vat_pln: Number(r.vat_pln ?? r.vat_total) || 0,
      gross_pln: Number(r.gross_pln ?? r.gross_total) || 0,
      currency: r.currency,
      payment_status: (r.payment_status as string | null) ?? null,
      source: 'app' as const,
    })),
    ...(ksefSalesRes.data ?? [])
      .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
      .map(r => ({
        id: r.id,
        number: r.invoice_number,
        status: 'issued',
        issue_date: r.issue_date,
        sale_date: saleDay(r),
        buyer_name: r.buyer_name,
        net_total: Number(r.net_amount) || 0,
        vat_total: Number(r.vat_amount) || 0,
        gross_total: Number(r.gross_amount) || 0,
        net_pln: Number(r.net_pln ?? r.net_amount) || 0,
        vat_pln: Number(r.vat_pln ?? r.vat_amount) || 0,
        gross_pln: Number(r.gross_pln ?? r.gross_amount) || 0,
        currency: r.currency || 'UAH',
        payment_status: (r.payment_status as string | null) ?? null,
        source: 'ksef' as const,
      })),
  ].sort((a, b) => b.sale_date.localeCompare(a.sale_date) || String(b.issue_date).localeCompare(String(a.issue_date)))
  // Kafelek „Sprzedaż” i wynik: miesiąc wg daty sprzedaży (koszty dopasowane do przychodu)
  const sales = allSales.filter(r => inSalePeriod(r, from, to))
  // Kafelek „VAT”: VAT należny wg daty obowiązku podatkowego (art. 19a ustawy o VAT): data sprzedaży,
  // a gdy w Rejestrach VAT ustawiono „Data dla VAT” = data wystawienia (np. usługi budowlane dla firm) – data wystawienia
  const jpkSettings = jpkRes.data
  const vatSetting: TaxDateBasis =
    (jpkSettings as { jpk_tax_basis?: string } | null)?.jpk_tax_basis === 'issue' ? 'issue' : 'sale'
  // Rozliczenia od księgowej poprawiają szacunek (data VAT, wypłaty, ostatnia zaliczka); bez nich liczymy wg ustawień
  const known = access.invoices && access.documents ? await loadAccountantAmounts(companyId!, month) : null
  const vatBasis = known
    ? await vatBasisFor(companyId!, month, vatSetting, known.vat, ksefSale).catch(() => vatSetting)
    : vatSetting
  const inMonth = (d: string) => d >= from && d <= to
  const vatSales = allSales.filter(r => r.status === 'issued' && inMonth(vatOutputDay(r, vatBasis)))
  // Okno „Sprzedaż”: przełącznik wg daty wystawienia (z wersjami roboczymi), sortowane po dacie wystawienia
  const issueSales = allSales
    .filter(r => inIssuePeriod(r, from, to))
    .sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)))
  const purchases = purchasesRes.data ?? []
  const cash = sumCashReports(cashReports)
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100

  const empty = { net: 0, vat: 0, gross: 0, recent: [], list: [] }
  const issuedSales = sales.filter(s => s.status === 'issued')
  // Podsumowanie faktur w oknie „Sprzedaż” (bez wersji roboczych, w UAH), osobno dla obu dat
  const totals = (rows: typeof allSales) => {
    const issued = rows.filter(s => s.status === 'issued')
    return {
      count: issued.length,
      net: sum(issued.map(s => s.net_pln)),
      vat: sum(issued.map(s => s.vat_pln)),
      gross: sum(issued.map(s => s.gross_pln)),
    }
  }
  const row = (s: (typeof allSales)[number]) => ({
    id: s.id,
    number: s.number,
    status: s.status,
    issue_date: s.issue_date,
    sale_date: s.sale_date,
    buyer_name: s.buyer_name,
    net: s.net_pln,
    vat: s.vat_pln,
    gross_total: s.gross_total,
    gross_pln: s.gross_pln,
    currency: s.currency,
    source: s.source,
    payment_status: s.payment_status,
  })

  // Podatek dochodowy i VAT naliczony wg przepisów (lib/closing/tax-dates.ts):
  // przychód wg wcześniejszej z dat sprzedaży i wystawienia, koszt wg daty księgowania (przed zaksięgowaniem – wystawienia),
  // zaliczka narastająco od początku roku, VAT naliczony w miesiącu otrzymania faktury (nie wcześniej niż data sprzedaży)
  let incomeTax: null | IncomeTaxSummary = null
  let vatIn: null | { vat: number; list: ReturnType<typeof purchaseRow>[] } = null
  if (access.invoices && access.documents) {
    const co = coRes.data as {
      tax_form?: string | null
      ryczalt_rate?: number | null
      vat_payer?: boolean | null
    } | null
    const rule = incomeTaxRule(co?.tax_form, co?.ryczalt_rate)
    const vatPayer = co?.vat_payer !== false
    const year = Number(month.slice(0, 4))
    const m = Number(month.slice(5, 7))
    const {
      figures,
      purchases: widePurchases,
      payroll = [],
    } = await loadIncomeYear(companyId!, month, {
      vatPayer,
      ksefSale,
      purchasesFrom: shiftDay(from, -120),
      // Suma płac tylko dla osób, które widzą finanse firmy
      payroll: access.finance,
    })
    const vatRows: ReturnType<typeof purchaseRow>[] = []
    let vatInSum = 0
    for (const p of widePurchases) {
      if (!vatPayer || !inMonth(vatDeductDay(p))) continue
      const vat = deductibleVat(p)
      if (!vat) continue
      vatInSum += vat
      vatRows.push({ ...purchaseRow(p), vat: Math.round(vat * 100) / 100 })
    }
    vatIn = {
      vat: sum([vatInSum]),
      list: vatRows.sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date))).slice(0, 100),
    }
    // Spółka na CIT bez listy płac w programie: wypłaty ze składek ZUS (tylko dla osób, które widzą finanse).
    // U przedsiębiorcy na PIT składki są też jego własne, więc wypłat z nich nie liczymy.
    const citPayroll = known && access.finance && rule.taxType === 'CIT' && rule.base === 'income'
    const guessed = citPayroll ? missingPayroll(month, known.zus, payroll) : []
    const settled = known && access.finance ? known.settled : null
    const filled = figures.map((f, i) => ({ revenue: f.revenue, costs: f.costs + (guessed[i] ?? 0) }))
    const cur = advanceAfter(rule, filled, rule.scale ? pitParams(year) : null, settled)
    const since = settled == null || rule.taxType !== 'CIT' || rule.base !== 'income' ? 1 : settled + 2
    incomeTax = {
      label: rule.label,
      rate: rule.rate,
      base: rule.base,
      note: rule.note,
      missing: !!rule.missing,
      vatPayer,
      revenue: cur.revenue,
      costs: cur.costs,
      income: cur.income,
      tax: cur.advance,
      payrollEstimate: guessed[m - 1] ?? 0,
      fromAccountant: access.finance && rule.taxType === 'CIT' ? (known?.citThisMonth ?? null) : null,
      ytd: {
        revenue: cur.ytdRevenue,
        costs: cur.ytdCosts,
        income: cur.ytdIncome,
        tax: cur.ytdTax,
        paidBefore: cur.paidBefore,
        since: `${year}-${String(since).padStart(2, '0')}`,
      },
    }
  }
  const items = await itemsP
  return NextResponse.json({
    month,
    access,
    checklist,
    items,
    taxes: access.finance ? withEffectiveDue(taxesRes.data) : [],
    due,
    estimates,
    sales: access.invoices
      ? {
          issued: issuedSales.length,
          drafts: sales.length - issuedSales.length,
          net: sum([...issuedSales.map(s => s.net_pln), cash.net]),
          vat: sum([...vatSales.map(s => s.vat_pln), cash.vat]),
          gross: sum([...issuedSales.map(s => s.gross_pln), cash.gross]),
          recent: sales.slice(0, 3),
          // Pełna lista miesiąca do rozwinięcia kafelka „Sprzedaż” na pulpicie
          list: sales.slice(0, 100).map(row),
          // Kafelek „VAT”: faktury wg daty obowiązku podatkowego VAT
          vatList: vatSales.slice(0, 100).map(row),
          vatBasis,
          // Okno „Sprzedaż” → „Wg daty wystawienia”
          issueDrafts: issueSales.filter(s => s.status !== 'issued').length,
          issueList: issueSales.slice(0, 100).map(row),
          totals: { sale: totals(sales), issue: totals(issueSales) },
          cash: {
            reports: cash.count,
            receipts: cash.receipts,
            net: cash.net,
            vat: cash.vat,
            gross: cash.gross,
            toVerify: cashReports.filter(c => c.status === 'to_verify').length,
          },
        }
      : { ...empty, issued: 0, drafts: 0, issueDrafts: 0, totals: { sale: totals([]), issue: totals([]) } },
    incomeTax,
    purchases: access.documents
      ? {
          count: purchases.length,
          net: sum(purchases.map(p => p.net_pln ?? p.net_amount)),
          // VAT naliczony do odliczenia w tym miesiącu (wg daty otrzymania / księgowania), a bez uprawnień do sprzedaży – suma z faktur miesiąca
          vat: vatIn ? vatIn.vat : sum(purchases.map(p => p.vat_pln ?? p.vat_amount)),
          vatList: vatIn?.list ?? [],
          gross: sum(purchases.map(p => p.gross_pln ?? p.gross_amount)),
          recent: purchases.slice(0, 3),
          // Pełna lista miesiąca do rozwinięcia kafelka „Zakupy” na pulpicie
          list: purchases.slice(0, 100).map(purchaseRow),
        }
      : { ...empty, count: 0 },
  })
}

/** POST { company_id, month } — klient potwierdza komplet dokumentów za miesiąc. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const month: string = body.month ?? ''
  const g = await guardCompany(companyId, undefined, 'accounting', undefined, true)
  if (g.error) return g.error
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_month')

  const r = await confirmMonthComplete(companyId!, month, g.user.id)
  if (!r.ok && r.reason === 'error')
    return NextResponse.json({ error: safeErrorText(r.message) }, { status: safeErrorStatus(r.message) })
  if (!r.ok)
    return NextResponse.json(
      { error: 'Księgowa nie przygotowała jeszcze listy dokumentów na ten miesiąc' },
      { status: 404 },
    )
  return NextResponse.json({ checklist: r.checklist })
}

interface IncomeTaxSummary {
  label: string
  rate: number
  base: string
  note: string | null
  /** forma opodatkowania nieustawiona – podatku nie liczymy */
  missing: boolean
  revenue: number
  costs: number
  income: number
  /** zaliczka za miesiąc: podatek od początku roku minus zaliczki za poprzednie miesiące */
  tax: number
  vatPayer: boolean
  /** wypłaty z tego miesiąca oszacowane ze składek ZUS (0 = lista płac jest w programie albo brak danych) */
  payrollEstimate: number
  /** CIT za ten miesiąc od księgowej */
  fromAccountant: number | null
  /** since = pierwszy miesiąc po ostatniej zaliczce od księgowej (bez niej styczeń) */
  ytd: { revenue: number; costs: number; income: number; tax: number; paidBefore: number; since: string }
}

type PurchaseLike = {
  id: string
  invoice_number: string | null
  issue_date: string
  seller_name: string | null
  net_amount: number | null
  vat_amount: number | null
  gross_amount: number | null
  net_pln?: number | null
  vat_pln?: number | null
  gross_pln?: number | null
  currency: string | null
  origin?: string | null
  payment_status?: unknown
}

function purchaseRow(p: PurchaseLike) {
  return {
    id: p.id,
    invoice_number: p.invoice_number,
    issue_date: p.issue_date,
    seller_name: p.seller_name,
    net: Number(p.net_pln ?? p.net_amount) || 0,
    vat: Number(p.vat_pln ?? p.vat_amount) || 0,
    gross_amount: p.gross_amount,
    gross_pln: Number(p.gross_pln ?? p.gross_amount) || 0,
    currency: p.currency,
    origin: p.origin === 'photo' ? 'photo' : p.origin === 'misk' ? 'misk' : 'ksef',
    payment_status: (p.payment_status as string | null) ?? null,
  }
}

function shiftDay(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
