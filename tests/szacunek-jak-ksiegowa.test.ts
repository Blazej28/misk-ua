import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

/** Panel klienta: szacunek VAT i CIT dopasowany do kwot, które przysłała już księgowa. */
const h = vi.hoisted(() => ({ db: null as unknown as ChaosDb, permissions: [] as string[] }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({
    access: { isSuperAdmin: false, role: 'accountant', permissions: h.permissions },
  }),
}))
vi.mock('@/lib/ksef/exchange-rates', () => ({ ensureKsefExchangeRatesQuietly: async () => undefined }))
vi.mock('@/lib/invoicing/sale-date-column', () => ({ ksefHasSaleDate: async () => true }))
vi.mock('@/lib/cash-register/server', () => ({ loadCashReports: async () => ({ reports: [] }) }))
vi.mock('@/lib/assets/server', () => ({ loadAssets: async () => ({ assets: [] }), monthlyDepreciation: () => ({}) }))
vi.mock('@/lib/invoicing/delivered-orders', () => ({ paidOrders: async () => [] }))
vi.mock('@/lib/closing/revenue-window', async o => ({
  ...((await o()) as object),
  manualRevenueDates: async () => [],
}))

import { GET } from '@/app/api/client/month-summary/route'
import { advanceAfter, chooseVatBasis, missingPayroll, payrollPerZus } from '@/lib/closing/accountant-match'
import { incomeTaxRule } from '@/lib/closing/tax'
import { receiptDay } from '@/lib/closing/tax-dates'

let n = 0
const base = (extra: Record<string, unknown>) => ({
  id: `r${++n}`,
  company_id: 'c1',
  ksef_number: `K${n}`,
  review_status: 'new',
  private_status: null,
  currency: 'PLN',
  origin: 'ksef',
  booking_type: 'none',
  ...extra,
})
const sale = (sale_date: string, issue_date: string, net: number) =>
  base({ subject_type: 'Subject1', sale_date, issue_date, net_amount: net, vat_amount: net * 0.23 })
const buy = (date: string, net: number, extra: Record<string, unknown> = {}) =>
  base({
    subject_type: 'Subject2',
    sale_date: date,
    issue_date: date,
    invoicing_date: date,
    net_amount: net,
    vat_amount: net * 0.23,
    ...extra,
  })
const tax = (month: string, tax_type: string, amount: number, source: string | null = null) => ({
  id: `t${++n}`,
  company_id: 'c1',
  month,
  tax_type,
  amount,
  source,
  sent_at: '2026-12-01',
  status: 'paid',
})
const get = async (month = '2026-11') =>
  (await GET(new NextRequest(`https://pl.misk.work/api/x?company_id=c1&month=${month}`))).json()

beforeEach(() => {
  h.db = new ChaosDb()
  h.permissions = ['invoices', 'documents', 'finance']
  h.db.tables.companies = [{ id: 'c1', tax_form: 'cit_9', vat_payer: true }]
  // Każda usługa jest wykonana w jednym miesiącu, a faktura wystawiona w następnym (roboty budowlane)
  h.db.tables.ksef_imported_invoices = [
    sale('2026-08-31', '2026-09-02', 100_000),
    sale('2026-09-30', '2026-10-02', 200_000),
    sale('2026-10-31', '2026-11-02', 300_000),
    sale('2026-11-30', '2026-12-02', 400_000),
    buy('2026-09-10', 50_000),
    buy('2026-10-10', 50_000),
    buy('2026-11-10', 50_000),
  ]
})

describe('VAT (szacunek)', () => {
  it('bez kwot od księgowej liczy wg ustawienia firmy (data sprzedaży)', async () => {
    const { sales } = await get()
    expect(sales).toMatchObject({ vat: 92_000, vatBasis: 'sale' })
  })

  it('księgowa rozliczała poprzednie miesiące wg daty wystawienia: szacunek też', async () => {
    h.db.tables.tax_obligations = [tax('2026-09', 'VAT', 11_500), tax('2026-10', 'VAT', 34_500)]
    const { sales, purchases } = await get()
    expect(sales).toMatchObject({ vat: 69_000, vatBasis: 'issue' })
    expect(purchases.vat).toBe(11_500)
  })

  it('wpłaty odtworzone z banku i sam oglądany miesiąc nie zmieniają daty', async () => {
    h.db.tables.tax_obligations = [
      tax('2026-09', 'VAT', 11_500, 'bank'),
      tax('2026-10', 'VAT', 34_500),
      tax('2026-11', 'VAT', 57_500),
    ]
    expect((await get()).sales.vatBasis).toBe('sale')
  })

  it('faktury z całego roku wczytane hurtem w listopadzie nie odliczają VAT w listopadzie', async () => {
    h.db.tables.ksef_imported_invoices.push(
      ...['2026-01-15', '2026-05-15', '2026-11-15'].map(d =>
        buy(d, 1000, { invoicing_date: null, imported_at: '2026-11-25T10:00:00Z' }),
      ),
    )
    expect((await get()).purchases.vat).toBe(11_730)
    expect(receiptDay({ origin: 'photo', issue_date: '2026-10-02', imported_at: '2026-11-04' })).toBe('2026-11-04')
  })

  it('data zmienia się tylko przy wyraźnej przewadze', () => {
    const c = (accountant: number, s: number, i: number) => ({ accountant, sale: s, issue: i })
    expect(chooseVatBasis('sale', [c(100, 200, 100)])).toBe('sale')
    expect(chooseVatBasis('sale', [c(100, 103, 100), c(100, 102, 100)])).toBe('sale')
    expect(chooseVatBasis('sale', [c(100, 150, 140), c(100, 150, 60)])).toBe('sale')
    expect(chooseVatBasis('issue', [c(100, 101, 150), c(100, 99, 20)])).toBe('sale')
  })
})

describe('CIT (szacunek)', () => {
  it.skipIf(IS_UA)('liczy od ostatniej zaliczki księgowej i dolicza wypłaty ze składek ZUS', async () => {
    h.db.tables.tax_obligations = [
      tax('2026-10', 'CIT', 7000),
      tax('2026-11', 'CIT', 23_000),
      tax('2026-10', 'ZUS', 10_000),
    ]
    // duży koszt ze stycznia bez faktur sprzedaży nie zjada zaliczki za listopad
    h.db.tables.ksef_imported_invoices.push(buy('2026-01-10', 5_000_000))
    const { incomeTax } = await get()
    expect(incomeTax).toMatchObject({ payrollEstimate: 28_700, fromAccountant: 23_000, ytd: { since: '2026-11' } })
    expect(incomeTax.costs).toBe(78_700)
    expect(incomeTax.tax).toBeCloseTo((400_000 - 78_700) * 0.09, 2)
  })

  it('lista płac w programie zastępuje szacunek ze składek', async () => {
    h.db.tables.tax_obligations = [tax('2026-10', 'ZUS', 10_000)]
    h.db.tables.payroll_lists = [
      {
        id: 'l1',
        company_id: 'c1',
        status: 'approved',
        payment_date: '2026-11-10',
        pay_period_end: '2026-10-31',
        total_gross: 20_000,
        total_company_contributions: 4000,
      },
    ]
    expect((await get()).incomeTax).toMatchObject({ payrollEstimate: 0, costs: 74_000 })
  })

  it('bez dostępu do finansów nie widać wypłat ani kwoty od księgowej', async () => {
    h.permissions = ['invoices', 'documents']
    h.db.tables.tax_obligations = [tax('2026-11', 'CIT', 23_000), tax('2026-10', 'ZUS', 10_000)]
    expect((await get()).incomeTax).toMatchObject({ payrollEstimate: 0, fromAccountant: null, costs: 50_000 })
  })

  it('przedsiębiorca na PIT: składki właściciela nie są wypłatami', async () => {
    h.db.tables.companies = [{ id: 'c1', tax_form: 'liniowy', vat_payer: true }]
    h.db.tables.tax_obligations = [tax('2026-10', 'ZUS', 2000), tax('2026-10', 'CIT', 1)]
    expect((await get()).incomeTax).toMatchObject({ payrollEstimate: 0, ytd: { since: '2026-01' } })
  })

  it('proporcja wypłat do ZUS z list firmy, a miesiąc wypłaty bierze ZUS za poprzedni miesiąc', () => {
    const zus = new Map([
      ['2025-12', 100],
      ['2026-01', 200],
      ['2026-02', 300],
    ])
    const lists = [{ month: '2026-02', paidIn: '2026-03', cost: 900 }]
    expect(payrollPerZus(lists, zus)).toBe(3)
    expect(payrollPerZus([], zus)).toBe(2.87)
    expect(missingPayroll('2026-03', zus, lists)).toEqual([300, 600, 0])
  })

  it.skipIf(IS_UA)('zaliczka po rozliczonym miesiącu nie zależy od wcześniejszych strat', () => {
    const f = [
      { revenue: 0, costs: 500 },
      { revenue: 100, costs: 0 },
      { revenue: 1000, costs: 0 },
    ]
    const rule = incomeTaxRule('cit_9')
    expect(advanceAfter(rule, f, null, 1).advance).toBe(90)
    expect(advanceAfter(rule, f, null, null).advance).toBe(54)
  })
})
