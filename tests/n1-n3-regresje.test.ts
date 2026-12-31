import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Zaliczki, zasiłki, koszty CIT i składki właściciela – przykłady policzone ręcznie wg przepisów (22.12.2026)

let db: ChaosDb
const reg = vi.hoisted(() => ({ value: null as unknown }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => db }))
vi.mock('@/lib/assets/server', async orig => ({
  ...(await orig<object>()),
  loadAssets: async () => ({ assets: [] }),
}))
vi.mock('@/lib/jpk/vat-register', async orig => ({
  ...(await orig<object>()),
  buildVatRegister: async () => reg.value,
}))

import { withOldTaxAmounts } from '@/lib/closing/check'
import { computeMonthState } from '@/lib/closing/state'
import { taxCost } from '@/lib/closing/tax-cost'
import { proposeEntries, validateEntry } from '@/lib/gl/auto'
import { calculatePayroll } from '@/lib/hr/payroll-engine'
import { defaultPayrollParams } from '@/lib/hr/payroll-params'
import { splitSickLeave } from '@/lib/hr/sickness'
import { fullyPaidWithoutFinal } from '@/lib/invoicing/advances-core'
import { issueWithAdvances } from '@/lib/invoicing/advance-lock'
import { exemptSellerProblem } from '@/lib/invoicing/exempt-seller'
import { issueInvoice, resolveAdvances } from '@/lib/invoicing/invoice-service'
import { buildKpirBook, type KpirBook } from '@/lib/kpir/book'
import { computePitYear, zusVariantInMonth } from '@/lib/kpir/settlement'

const C = '00000000-0000-4000-8000-0000000000c1'
const invoice = (id: string, kind: string, net: number, extra: object = {}) => ({
  id,
  company_id: C,
  kind,
  status: 'issued',
  number: id,
  issue_date: '2026-12-10',
  sale_date: '2026-12-10',
  currency: 'UAH',
  net_total: net,
  vat_total: net * 0.23,
  gross_total: net * 1.23,
  vat_breakdown: [{ code: '23', net, vat: net * 0.23, gross: net * 1.23 }],
  buyer_nip: '5260250274',
  buyer_name: 'Klient',
  ...extra,
})
/** Kopia zaliczki zapisana przy fakturze końcowej. */
const ref = (z: ReturnType<typeof invoice>) => ({
  id: z.id,
  gross_total: z.gross_total,
  vat_breakdown: z.vat_breakdown,
})
const company = (extra: object = {}) => ({
  id: C,
  name: 'Firma',
  vat_payer: true,
  legal_form: 'spolka_zoo',
  tax_form: 'cit_9',
  ...extra,
})
const jdg = () => company({ legal_form: 'jdg', tax_form: 'liniowy', accounting_records: 'kpir' })

beforeEach(() => {
  db = new ChaosDb()
  db.tables.companies = [company()]
  reg.value = { sales: [], purchases: [], taxDue: 0, taxDeductible: 0, warnings: [] }
})

const account = async (month: string, nr: string) =>
  (await proposeEntries(C, month))
    .flatMap(e => e.lines)
    .filter(l => l.account_number === nr)
    .reduce((s, l) => s + (l.side === 'Ma' ? 1 : -1) * l.amount, 0)

describe('zaliczki w księgach', () => {
  it('dwie zaliczki i faktura końcowa: przychód 700 to całe zamówienie, konto 840 schodzi do zera', async () => {
    const z1 = invoice('Z1', 'ZAL', 20_000, { issue_date: '2026-10-05', sale_date: '2026-10-05' })
    const z2 = invoice('Z2', 'ZAL', 30_000, { issue_date: '2026-11-05', sale_date: '2026-11-05' })
    db.tables.sales_invoices = [z1, z2, invoice('R', 'ROZ', 30_000, { advance_invoices: [ref(z1), ref(z2)] })]
    expect([await account('2026-10', '700'), await account('2026-11', '700')]).toEqual([0, 0])
    expect(await account('2026-12', '700')).toBe(80_000)
    let left = 0
    for (const m of ['2026-10', '2026-11', '2026-12']) left += await account(m, '840')
    expect(left).toBe(0)
  })
  it('waluta: zaliczka schodzi z 840 po kursie, po którym na nie weszła', async () => {
    const z = invoice('Z', 'ZAL', 1000, {
      issue_date: '2026-11-05',
      sale_date: '2026-11-05',
      currency: 'EUR',
      exchange_rate: 4.2,
    })
    db.tables.sales_invoices = [
      z,
      invoice('R', 'ROZ', 500, { currency: 'EUR', exchange_rate: 4.3, advance_invoices: [ref(z)] }),
    ]
    expect((await account('2026-11', '840')) + (await account('2026-12', '840'))).toBe(0)
    // przychód całego zamówienia po kursie faktury końcowej (1500 × 4,30), ujemna różnica kursowa od zaliczki 100 грн
    expect(await account('2026-12', '700')).toBe(6450)
    expect(await account('2026-12', '751-RK')).toBe(-100)
    expect(await account('2026-12', '750-RK')).toBe(0)
  })
  it('waluta: dwie zaliczki po różnych kursach i spadek kursu dają dodatnią różnicę, dowód się bilansuje', async () => {
    const eur = (rate: number) => ({ currency: 'EUR', exchange_rate: rate })
    const z1 = invoice('Z1', 'ZAL', 1000, { issue_date: '2026-10-05', ...eur(4.5) })
    const z2 = invoice('Z2', 'ZAL', 2000, { issue_date: '2026-11-05', ...eur(4.4) })
    db.tables.sales_invoices = [z1, z2, invoice('R', 'ROZ', 500, { ...eur(4.3), advance_invoices: [ref(z1), ref(z2)] })]
    expect(await account('2026-12', '700')).toBe(15_050)
    expect(await account('2026-12', '750-RK')).toBe(400)
    for (const e of await proposeEntries(C, '2026-12')) expect(validateEntry(e)).toBeNull()
  })
  it('waluta bez kursu zaliczki: program nie zgaduje różnicy kursowej', async () => {
    const z = invoice('Z', 'ZAL', 1000, { issue_date: '2026-11-05', currency: 'EUR', exchange_rate: null })
    db.tables.sales_invoices = [
      z,
      invoice('R', 'ROZ', 500, { currency: 'EUR', exchange_rate: 4.3, advance_invoices: [ref(z)] }),
    ]
    expect(await account('2026-12', '751-RK')).toBe(0)
    expect(await account('2026-12', '750-RK')).toBe(0)
  })
  it('korekta zaliczki: 840 maleje o zwrot, a faktura końcowa zdejmuje resztę', async () => {
    const z = invoice('Z', 'ZAL', 4000, { issue_date: '2026-10-05', sale_date: '2026-10-05' })
    const k = invoice('K', 'KOR_ZAL', -1500, { issue_date: '2026-11-05', corrected_invoice_id: 'Z' })
    db.tables.sales_invoices = [z, k]
    const refs = await resolveAdvances(C, ['Z'])
    db.tables.sales_invoices.push(invoice('R', 'ROZ', 7500, { advance_invoices: refs }))
    let left = 0
    for (const m of ['2026-10', '2026-11', '2026-12']) left += await account(m, '840')
    expect(left).toBe(0)
    expect(await account('2026-11', '700')).toBe(0)
    expect(await account('2026-12', '700')).toBe(10_000)
  })
  it('zasiłek wypłacony za ZUS nie jest kosztem wynagrodzeń', async () => {
    db.tables.payroll_lists = [
      { id: 'L', company_id: C, status: 'paid', pay_period_end: '2026-12-31', total_gross: 7000, total_net: 5000 },
    ]
    db.tables.payroll_entries = [
      { payroll_list_id: 'L', benefits: 2000, 'details->zusBenefits': 2000, details: { zusBenefits: 2000 } },
    ]
    expect(await account('2026-12', '404')).toBe(-5000)
  })
})

describe('zaliczki w KPiR', () => {
  beforeEach(() => {
    db.tables.companies = [jdg()]
  })
  it('zaliczka nie jest przychodem, faktura końcowa ma całe zamówienie', async () => {
    const z = invoice('Z', 'ZAL', 10_000, { issue_date: '2026-11-05', sale_date: '2026-11-05' })
    db.tables.sales_invoices = [z, invoice('R', 'ROZ', 90_000, { advance_invoices: [ref(z)] })]
    const book = await buildKpirBook(C, 2026)
    expect(book.months.map(m => m.revenue).filter(Boolean)).toEqual([100_000])
    expect(book.months[11].revenue).toBe(100_000)
  })
  it('zaliczka z poprzedniego roku jest przychodem w roku faktury końcowej', async () => {
    const z = invoice('Z', 'ZAL', 10_000, { issue_date: '2025-12-05', sale_date: '2025-12-05' })
    db.tables.sales_invoices = [z, invoice('R', 'ROZ', 90_000, { advance_invoices: [ref(z)] })]
    expect((await buildKpirBook(C, 2025)).months[11].revenue).toBe(0)
    expect((await buildKpirBook(C, 2026)).months[11].revenue).toBe(100_000)
  })
  it('zaliczki na 100% bez faktury końcowej: ostrzeżenie zamiast zgadywania dnia dostawy', async () => {
    db.tables.sales_invoices = [invoice('Z', 'ZAL', 10_000, { order_total: 12_300 })]
    expect((await buildKpirBook(C, 2026)).warnings.join()).toContain('Zaliczki na całe zamówienie bez faktury końcowej')
  })
  it('fullyPaidWithoutFinal: dopiero suma zaliczek równa zamówieniu, bez już rozliczonych', () => {
    const a = (id: string, gross: number) => ({ id, number: id, buyer: 'K', gross, orderTotal: 1000 })
    expect(fullyPaidWithoutFinal([a('1', 400)], new Set())).toEqual([])
    expect(fullyPaidWithoutFinal([a('1', 400), a('2', 600)], new Set())).toHaveLength(1)
    expect(fullyPaidWithoutFinal([a('1', 400), a('2', 600)], new Set(['1']))).toEqual([])
  })
})

describe('jedna zaliczka, jedna faktura końcowa', () => {
  const z = invoice('Z', 'ZAL', 1000)
  it('z dwóch równoległych wystawień drugie dostaje odmowę, a blokada znika', async () => {
    const roz = (id: string) => invoice(id, 'ROZ', 500, { status: 'draft', advance_invoices: [ref(z)] })
    db.tables.sales_invoices = [{ ...z }, roz('R1'), roz('R2')]
    const issue = (id: string) =>
      issueWithAdvances(id, async () => {
        await new Promise(r => setTimeout(r, 20))
        db.rows('sales_invoices').find(x => x.id === id)!.status = 'issued'
        return { number: id }
      })
    const res = await Promise.all([issue('R1'), issue('R2')])
    expect(res.filter(r => 'number' in r)).toHaveLength(1)
    expect(res.find(r => 'error' in r)).toEqual({ error: expect.stringContaining('już rozliczona') })
    expect(db.rows('sales_invoices').find(x => x.id === 'Z')!.issuing_at).toBeNull()
  })
  it('wybór zaliczki: rozliczona już gdzie indziej albo w innej walucie → odmowa', async () => {
    db.tables.sales_invoices = [{ ...z }, invoice('R1', 'ROZ', 500, { advance_invoices: [ref(z)] })]
    expect(await resolveAdvances(C, ['Z'])).toEqual({ error: expect.stringContaining('R1') })
    expect(await resolveAdvances(C, ['Z'], { invoiceId: 'R1' })).toHaveLength(1)
    expect(await resolveAdvances(C, ['Z'], { invoiceId: 'R1', currency: 'EUR' })).toHaveProperty('error')
  })
  it('korekta zaliczki i faktury końcowej nie wychodzi z błędnym rodzajem', async () => {
    const draft = (id: string, corrected_invoice_id: string) =>
      invoice(id, 'KOR', -100, { status: 'draft', number: null, corrected_invoice_id })
    db.tables.sales_invoices = [{ ...z }, invoice('R', 'ROZ', 500), draft('KZ', 'Z'), draft('KR', 'R')]
    for (const id of ['KZ', 'KR'])
      expect(await issueInvoice(id, 'U')).toEqual({ error: expect.stringContaining('zapisz ponownie') })
  })
})

describe('podpowiedź CIT w Rozliczeniu miesiąca', () => {
  const setup = (sale: number, buys: { net: number; category: string | null }[]) => {
    const rows = buys.map((b, i) => ({
      id: `P${i}`,
      company_id: C,
      subject_type: 'Subject2',
      review_status: 'accepted',
      booking_type: 'cost',
      invoice_number: `P${i}`,
      issue_date: '2026-12-08',
      booking_date: '2026-12-08',
      created_at: '2026-12-08',
      net_amount: b.net,
      vat_amount: b.net * 0.23,
      kpir_category: b.category,
      vat_deduction: null,
      currency: 'UAH',
    }))
    db.tables.ksef_imported_invoices = rows
    db.tables.sales_invoices = [invoice('S', 'VAT', sale)]
    reg.value = {
      sales: [
        { source: 'app', id: 'S', doc_number: 'S', counterparty_name: 'K', k: { K_19: sale, K_20: sale * 0.23 } },
      ],
      purchases: rows.map(r => ({
        source: 'ksef',
        id: r.id,
        doc_number: r.id,
        counterparty_name: 'D',
        k: { [r.kpir_category === 'fixed_asset' ? 'K_40' : 'K_42']: r.net_amount, K_43: r.vat_amount },
      })),
      taxDue: 0,
      taxDeductible: 0,
      warnings: [],
    }
  }
  it.skipIf(IS_UA)('środek trwały i wydatek niepodatkowy nie obniżają CIT: 50 000 × 9% = 4500', async () => {
    setup(50_000, [
      { net: 40_000, category: 'fixed_asset' },
      { net: 5000, category: 'not_tax_cost' },
    ])
    expect((await computeMonthState(C, '2026-12')).totals.income_tax).toBe(4500)
  })
  it.skipIf(IS_UA)('zwykły koszt obniża CIT: (50 000 − 20 000) × 9% = 2700', async () => {
    setup(50_000, [{ net: 20_000, category: null }])
    expect((await computeMonthState(C, '2026-12')).totals.income_tax).toBe(2700)
  })
  it('samochód używany też prywatnie: 75% z netto i połowy VAT', () => {
    expect(taxCost({ net: 1000, vat: 230, category: 'car_mixed' }, true)).toBe(836.25)
    expect(taxCost({ net: 1000, vat: 230, category: 'car_mixed' }, false)).toBe(922.5)
    expect(taxCost({ net: 1000, vat: 230 }, false)).toBe(1230)
    expect(taxCost({ net: 1000, vat: 230 }, true)).toBe(1000)
  })
  it('miesiąc zamknięty starą wersją nie zgłasza zmiany, gdy dokument się nie zmienił', () => {
    const item = { label: 'P', source: 'ksef' as const, vat: -230, revenue: 0, cost: 1000 }
    const now = { ...item, cost: 0, doc: { cost: 1000 } }
    expect(withOldTaxAmounts({ p: item }, { p: now }).p.cost).toBe(0)
    expect(withOldTaxAmounts({ p: { ...item, cost: 900 } }, { p: now }).p.cost).toBe(900)
  })
})

describe('płace: zasiłki, zdrowotna, Fundusz Pracy', () => {
  const run = (o: { salary?: number; start?: string; pit2?: boolean; absences?: object[]; hours?: number }) =>
    calculatePayroll({
      month: '2026-11',
      employee: {
        id: 'e',
        name: 'T',
        birthDate: '1980-01-01',
        pesel: null,
        pit2: o.pit2 ?? true,
        ppk: false,
        elevatedCosts: false,
        youthRelief: false,
        student: false,
        voluntarySickness: false,
        fpRelief: false,
      },
      contract: {
        id: 'c',
        type: 'employment_contract',
        salary: o.salary ?? 7000,
        salaryType: 'monthly',
        hoursPerWeek: o.hours ?? 40,
        startDate: o.start ?? '2024-01-01',
        endDate: null,
      },
      absences: (o.absences ?? []) as never,
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      params: defaultPayrollParams(2026).params,
    })
  const sick = (rsaCode: string) => [
    { type: 'sick_leave', from: '2026-11-01', to: '2026-11-30', amount: 4000, paidBy: 'payer', rsaCode },
  ]
  const fp = (r: ReturnType<typeof run>) => r.breakdown.employer.fp
  it('cały miesiąc na zasiłku 313: bez zdrowotnej; wynagrodzenie chorobowe 331: ze zdrowotną', () => {
    const zus = run({ absences: sick('313') })
    expect([zus.health, zus.zusBenefits]).toEqual([0, 4000])
    const pay = run({ absences: sick('331') })
    expect([pay.health, pay.zusBenefits]).toEqual([360, 0])
  })
  it('minimalna od 16. dnia miesiąca nadal daje składkę na Fundusz Pracy, poniżej minimalnej nie', () => {
    const half = run({ salary: 4806, start: '2026-11-16' })
    expect(half.gross).toBeLessThan(4806)
    expect(fp(half)).toBeCloseTo(half.gross * 0.0245, 2)
    expect(fp(run({ salary: 2403, hours: 20 }))).toBe(0)
  })
  it('niska pensja: zdrowotna najwyżej do zaliczki wg zasad z 2021 r.', () => {
    // 800 − 109,68 składek − 250 kosztów = 440; 440 × 17% = 74,80, z PIT-2 minus 43,76
    expect(run({ salary: 800, hours: 8 }).health).toBe(31.04)
    // bez PIT-2 limit 74,80 jest wyższy niż 9% × 690,32 = 62,13, więc zostaje 9%
    expect(run({ salary: 800, hours: 8, pit2: false }).health).toBe(62.13)
  })
  it('zwolnienie przez Nowy Rok', () => {
    const base = { from: '2026-12-20', to: '2027-01-15', cause: 'standard' as const, base: 6000, limit: 33 }
    const codes = (usedDays: number) =>
      splitSickLeave({ ...base, usedDays, paysBenefits: true }).map(p => [p.code, p.from, p.to])
    // 31 grudnia jeszcze wynagrodzenie: od stycznia nowy limit 33 dni
    expect(codes(0)).toEqual([
      ['331', '2026-12-20', '2026-12-31'],
      ['331', '2027-01-01', '2027-01-15'],
    ])
    // limit wyczerpany w grudniu: zasiłek trwa dalej
    expect(codes(30)).toEqual([
      ['331', '2026-12-20', '2026-12-22'],
      ['313', '2026-12-23', '2027-01-15'],
    ])
  })
})

describe('składki właściciela w podpowiedzi PIT', () => {
  const book = (o: { start?: string | null; variant?: string; revenue: number[] }) =>
    ({
      year: 2026,
      company: { tax_form: 'liniowy' },
      settings: { zus_variant: o.variant ?? 'duzy', zus_sickness: false, zus_deduct: true },
      businessStart: o.start ?? null,
      months: o.revenue.map((revenue, i) => ({ month: i + 1, revenue, costs: 0, byRate: {} })),
    }) as unknown as KpirBook
  const year = (last: number) => [...Array(11).fill(0), last]
  it('start w grudniu: składki za jeden miesiąc, nie za dwanaście', () => {
    const y = computePitYear(book({ start: '2026-12-01', revenue: year(20_000) }))
    expect(y.months.filter(m => m.social > 0).map(m => m.month)).toEqual([12])
    expect(y.months.filter(m => m.health > 0).map(m => m.month)).toEqual([12])
  })
  it('bez daty: od pierwszego miesiąca z zapisami, z wyjaśnieniem', () => {
    const y = computePitYear(book({ revenue: year(20_000) }))
    expect(y.months.filter(m => m.social > 0).map(m => m.month)).toEqual([12])
    expect(y.paramNotes.join()).toContain('Nie znamy daty rozpoczęcia')
  })
  it('ulga na start 6 pełnych miesięcy, potem preferencyjny 24 miesiące, potem pełny', () => {
    const v = (y: number, m: number, start: string) => zusVariantInMonth('ulga_na_start', y, m, start)
    expect([v(2026, 6, '2026-01-01'), v(2026, 7, '2026-01-01')]).toEqual(['ulga_na_start', 'preferencyjny'])
    // start w trakcie miesiąca: niepełny styczeń się nie liczy
    expect([v(2026, 7, '2026-01-15'), v(2026, 8, '2026-01-15')]).toEqual(['ulga_na_start', 'preferencyjny'])
    expect([v(2028, 6, '2026-01-01'), v(2028, 7, '2026-01-01')]).toEqual(['preferencyjny', 'duzy'])
    expect(v(2025, 12, '2026-01-01')).toBeNull()
    expect(zusVariantInMonth('duzy', 2026, 3, '2020-01-01')).toBe('duzy')
  })
})

describe('faktura z VAT od firmy zwolnionej z VAT', () => {
  const items = (vat_rate: string) => [{ vat_rate }]
  it('wymaga potwierdzenia; „zw”, korekta, proforma i czynny podatnik – nie', async () => {
    expect(await exemptSellerProblem(C, 'VAT', items('23'), false)).toBeNull()
    db.tables.companies = [company({ vat_payer: false })]
    expect(await exemptSellerProblem(C, 'VAT', items('23'), false)).toMatchObject({ vat_confirmation: true })
    expect(await exemptSellerProblem(C, 'VAT', items('23'), true)).toBeNull()
    expect(await exemptSellerProblem(C, 'VAT', items('zw'), false)).toBeNull()
    expect(await exemptSellerProblem(C, 'KOR', items('23'), false)).toBeNull()
    expect(await exemptSellerProblem(C, 'PRO', items('23'), false)).toBeNull()
  })
})
