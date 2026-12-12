import { incomeTaxRule, estimateIncomeTax } from '@/lib/closing/tax'
import { loadCashReports } from '@/lib/cash-register/server'
import { ensureKsefExchangeRatesQuietly } from '@/lib/ksef/exchange-rates'
import { sumCashReports } from '@/lib/cash-register/core'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canView } from '@/lib/team'
import { monthLabelLower, monthRange } from '@/lib/months'
import { notifyOffice } from '@/lib/office/server'
import { inIssuePeriod, inSalePeriod, saleDay, saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { ksefHasSaleDate } from '@/lib/invoicing/sale-date-column'
import { safeErrorText } from '@/lib/security/safe-error'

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
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy miesiąc' }, { status: 400 })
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
  const [, ksefSale, coRes, dueRes, cashReports] = await Promise.all([
    ensureKsefExchangeRatesQuietly(companyId),
    // Bez migracji 169 (kolumna sale_date) faktury z KSeF liczymy wg daty wystawienia
    ksefHasSaleDate(supabase),
    access.invoices && access.documents
      ? supabase.from('companies').select('tax_form, ryczalt_rate, vat_payer').eq('id', companyId!).maybeSingle()
      : Promise.resolve({ data: null }),
    // „Do zapłaty”: wszystkie wysłane przez księgową, jeszcze nie zapłacone w całości (z każdego okresu)
    access.finance
      ? supabase
          .from('tax_obligations')
          .select('id, month, tax_type, amount, paid_amount, due_date, status, account_number, notes, client_paid_at')
          .eq('company_id', companyId!)
          .not('sent_at', 'is', null)
          .neq('status', 'paid')
          .gt('amount', 0)
          .order('due_date', { ascending: true })
          .limit(50)
      : Promise.resolve(null),
    // Sprzedaż z kasy fiskalnej (raporty za ten miesiąc) liczy się do sprzedaży miesiąca
    access.invoices ? loadCashReports(companyId!, { fromMonth: month, toMonth: month }).then(r => r.reports).catch(() => []) : Promise.resolve([]),
  ])
  const [checklistRes, taxesRes, salesRes, purchasesRes, ksefSalesRes] = await Promise.all([
    supabase
      .from('monthly_checklists')
      .select('id, month, month_status, client_confirmed_complete, client_confirmed_at')
      .eq('company_id', companyId!)
      .eq('month', month)
      .maybeSingle(),
    supabase
      .from('tax_obligations')
      .select('id, tax_type, amount, due_date, status, paid_amount, notes, account_number')
      .eq('company_id', companyId!)
      .eq('month', month)
      .not('sent_at', 'is', null)
      .order('due_date', { ascending: true }),
    supabase
      .from('sales_invoices')
      .select('id, number, status, issue_date, sale_date, buyer_name, net_total, vat_total, gross_total, net_pln, vat_pln, gross_pln, currency, ksef_status, ksef_number, payment_status')
      .eq('company_id', companyId!)
      // Sprzedaż miesiąca wg daty sprzedaży, VAT wg daty wystawienia – pobieramy oba okresy
      .or(saleOrIssueFilter(from, to))
      .neq('status', 'cancelled')
      .neq('kind', 'PRO')
      .order('issue_date', { ascending: false })
      .limit(200),
    supabase
      .from('ksef_imported_invoices')
      .select('id, invoice_number, issue_date, seller_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, origin, payment_status')
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject2')
      // Wszystkie zakupy (KSeF, zdjęcia, e-mail) jak w Faktury → Zakupy: bez ukrytych i odrzuconych
      .not('review_status', 'in', '(hidden,rejected)')
      .gte('issue_date', from)
      .lte('issue_date', to)
      .order('issue_date', { ascending: false })
      .limit(200),
    // Sprzedaż wystawiona poza aplikacją i pobrana z KSeF
    supabase
      .from('ksef_imported_invoices')
      .select((ksefSale ? 'id, ksef_number, invoice_number, issue_date, sale_date, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status' : 'id, ksef_number, invoice_number, issue_date, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status') as 'id, ksef_number, invoice_number, issue_date, sale_date, buyer_name, net_amount, vat_amount, gross_amount, net_pln, vat_pln, gross_pln, currency, payment_status')
      .eq('company_id', companyId!)
      .eq('subject_type', 'Subject1')
      .neq('review_status', 'hidden')
      .or(saleOrIssueFilter(from, to, ksefSale))
      .order('issue_date', { ascending: false })
      .limit(500),
  ])

  let due: unknown[] = []
  if (dueRes) {
    const { data: dueRows } = dueRes
    due = (dueRows ?? []).filter(r => Number(r.amount) - Number(r.paid_amount || 0) > 0.005)
  }

  const checklist = checklistRes.data ?? null
  // Pozycje checklisty pobieramy równolegle z resztą (wynik czekamy na końcu)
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
    ...own.map(r => ({ id: r.id, number: r.number, status: r.status, issue_date: r.issue_date, sale_date: saleDay(r), buyer_name: r.buyer_name, net_total: Number(r.net_total) || 0, vat_total: Number(r.vat_total) || 0, gross_total: Number(r.gross_total) || 0, net_pln: Number(r.net_pln ?? r.net_total) || 0, vat_pln: Number(r.vat_pln ?? r.vat_total) || 0, gross_pln: Number(r.gross_pln ?? r.gross_total) || 0, currency: r.currency, payment_status: (r.payment_status as string | null) ?? null, source: 'app' as const })),
    ...(ksefSalesRes.data ?? [])
      .filter(r => !r.ksef_number || !ownKsef.has(r.ksef_number))
      .map(r => ({ id: r.id, number: r.invoice_number, status: 'issued', issue_date: r.issue_date, sale_date: saleDay(r), buyer_name: r.buyer_name, net_total: Number(r.net_amount) || 0, vat_total: Number(r.vat_amount) || 0, gross_total: Number(r.gross_amount) || 0, net_pln: Number(r.net_pln ?? r.net_amount) || 0, vat_pln: Number(r.vat_pln ?? r.vat_amount) || 0, gross_pln: Number(r.gross_pln ?? r.gross_amount) || 0, currency: r.currency || 'UAH', payment_status: (r.payment_status as string | null) ?? null, source: 'ksef' as const })),
  ].sort((a, b) => b.sale_date.localeCompare(a.sale_date) || String(b.issue_date).localeCompare(String(a.issue_date)))
  // Kafelek „Sprzedaż” i wynik: miesiąc wg daty sprzedaży (koszty dopasowane do przychodu)
  const sales = allSales.filter(r => inSalePeriod(r, from, to))
  // Kafelek „VAT”: VAT należny wg daty wystawienia
  const vatSales = allSales.filter(r => r.status === 'issued' && inIssuePeriod(r, from, to))
  // Okno „Sprzedaż”: przełącznik wg daty wystawienia (z wersjami roboczymi), sortowane po dacie wystawienia
  const issueSales = allSales
    .filter(r => inIssuePeriod(r, from, to))
    .sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)))
  const purchases = purchasesRes.data ?? []
  const cash = sumCashReports(cashReports)
  const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100

  const empty = { count: 0, net: 0, vat: 0, gross: 0, recent: [], list: [] }
  const issuedSales = sales.filter(s => s.status === 'issued')
  // Podsumowanie faktur w oknie „Sprzedaż” (bez wersji roboczych, w PLN), osobno dla obu dat
  const totals = (rows: typeof allSales) => {
    const issued = rows.filter(s => s.status === 'issued')
    return { count: issued.length, net: sum(issued.map(s => s.net_pln)), vat: sum(issued.map(s => s.vat_pln)), gross: sum(issued.map(s => s.gross_pln)) }
  }
  const row = (s: (typeof allSales)[number]) => ({ id: s.id, number: s.number, status: s.status, issue_date: s.issue_date, sale_date: s.sale_date, buyer_name: s.buyer_name, net: s.net_pln, vat: s.vat_pln, gross_total: s.gross_total, gross_pln: s.gross_pln, currency: s.currency, source: s.source, payment_status: s.payment_status })

  // Podatek dochodowy (szacunek za miesiąc) wg formy opodatkowania z karty firmy: CIT 9% / 19%, PIT liniowy / skala, ryczałt
  let incomeTax: null | { label: string; rate: number; base: string; note: string | null; revenue: number; costs: number; income: number; tax: number; vatPayer: boolean } = null
  if (access.invoices && access.documents) {
    const co = coRes.data as { tax_form?: string | null; ryczalt_rate?: number | null; vat_payer?: boolean | null } | null
    const rule = incomeTaxRule(co?.tax_form, co?.ryczalt_rate)
    const vatPayer = co?.vat_payer !== false
    const revenue = sum([...issuedSales.map(s => s.net_pln), cash.net])
    // Czynny podatnik VAT: koszt = netto; zwolniony z VAT: koszt = brutto
    const costs = sum(purchases.map(p => (vatPayer ? p.net_pln ?? p.net_amount : p.gross_pln ?? p.gross_amount)))
    const income = Math.round((revenue - costs) * 100) / 100
    incomeTax = { label: rule.label, rate: rule.rate, base: rule.base, note: rule.note, revenue, costs, income, tax: estimateIncomeTax(rule, revenue, income), vatPayer }
  }
  const items = await itemsP
  return NextResponse.json({
    month,
    access,
    checklist,
    items,
    taxes: access.finance ? taxesRes.data ?? [] : [],
    due,
    sales: access.invoices
      ? {
          count: sales.length,
          net: sum([...issuedSales.map(s => s.net_pln), cash.net]),
          vat: sum([...vatSales.map(s => s.vat_pln), cash.vat]),
          gross: sum([...issuedSales.map(s => s.gross_pln), cash.gross]),
          recent: sales.slice(0, 3),
          // Pełna lista miesiąca do rozwinięcia kafelka „Sprzedaż” na pulpicie
          list: sales.slice(0, 100).map(row),
          // Kafelek „VAT”: faktury wg daty wystawienia
          vatList: vatSales.slice(0, 100).map(row),
          // Okno „Sprzedaż” → „Wg daty wystawienia”
          issueCount: issueSales.length,
          issueList: issueSales.slice(0, 100).map(row),
          totals: { sale: totals(sales), issue: totals(issueSales) },
          cash: { reports: cash.count, receipts: cash.receipts, net: cash.net, vat: cash.vat, gross: cash.gross, toVerify: cashReports.filter(c => c.status === 'to_verify').length },
        }
      : empty,
    incomeTax,
    purchases: access.documents
      ? {
          count: purchases.length,
          net: sum(purchases.map(p => p.net_pln ?? p.net_amount)),
          vat: sum(purchases.map(p => p.vat_pln ?? p.vat_amount)),
          gross: sum(purchases.map(p => p.gross_pln ?? p.gross_amount)),
          recent: purchases.slice(0, 3),
          // Pełna lista miesiąca do rozwinięcia kafelka „Zakupy” na pulpicie
          list: purchases.slice(0, 100).map(p => ({ id: p.id, invoice_number: p.invoice_number, issue_date: p.issue_date, seller_name: p.seller_name, net: Number(p.net_pln ?? p.net_amount) || 0, vat: Number(p.vat_pln ?? p.vat_amount) || 0, gross_amount: p.gross_amount, gross_pln: Number(p.gross_pln ?? p.gross_amount) || 0, currency: p.currency, origin: p.origin === 'photo' ? 'photo' : p.origin === 'misk' ? 'misk' : 'ksef', payment_status: (p.payment_status as string | null) ?? null })),
        }
      : empty,
  })
}

/** POST { company_id, month } — klient potwierdza komplet dokumentów za miesiąc. */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId: string | undefined = body.company_id
  const month: string = body.month ?? ''
  const g = await guardCompany(companyId, undefined, 'accounting')
  if (g.error) return g.error
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Nieprawidłowy miesiąc' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('monthly_checklists')
    .update({
      client_confirmed_complete: true,
      client_confirmed_at: new Date().toISOString(),
      client_confirmed_by: g.user.id,
      month_status: 'dokumenty_przyjete',
      updated_at: new Date().toISOString(),
    })
    .eq('company_id', companyId!)
    .eq('month', month)
    .select('id, month, month_status, client_confirmed_complete, client_confirmed_at')
    .maybeSingle()
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Księgowa nie przygotowała jeszcze listy dokumentów na ten miesiąc' }, { status: 404 })
  // Biuro dostaje powiadomienie (opiekun księgowy klienta albo wszystkie księgowe firmy)
  const { data: company } = await supabase.from('companies').select('name').eq('id', companyId!).maybeSingle()
  await notifyOffice(companyId!, {
    title: `${company?.name ?? 'Klient'}: komplet dokumentów za ${monthLabelLower(month)}`,
    body: `Klient potwierdził komplet dokumentów za ${monthLabelLower(month)}. Można zaczynać księgowanie.`,
    type: 'documents_confirmed',
    metadata: { kind: 'documents_confirmed', month, link: '/companies/statusy' },
  }).catch(() => 0)
  return NextResponse.json({ checklist: data })
}
