import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Odpowiedzi księgowej z 24.12.2026: zaliczka na 100% bez faktury końcowej = przychód w dniu wydania towaru,
// który wpisuje firma; waluta po kursie sprzed dnia wydania, różnica kursowa osobno; bez kursu nic nie zgadujemy.

let db: ChaosDb
const reg = vi.hoisted(() => ({ value: null as unknown, rate: null as number | null }))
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
vi.mock('@/lib/invoicing/fx-rate', () => ({
  fetchHomeRate: async (_c: string, date: string) => {
    if (!reg.rate) throw new Error('NBP nie odpowiada')
    return { rate: reg.rate, date, table: 'T', source: 'NBP' }
  },
}))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({ access: { user: { id: 'U' }, role: 'owner', permissions: ['invoices'] } }),
}))

import { GET, POST } from '@/app/api/invoicing/invoices/[id]/delivery/route'
import { computeMonthState } from '@/lib/closing/state'
import { proposeEntries, validateEntry } from '@/lib/gl/auto'
import { issueWithAdvances } from '@/lib/invoicing/advance-lock'
import { buildKpirBook } from '@/lib/kpir/book'

const C = '00000000-0000-4000-8000-0000000000c1'
const zal = (id: string, net: number, order: number, extra: object = {}) => ({
  id,
  company_id: C,
  kind: 'ZAL',
  status: 'issued',
  number: id,
  issue_date: '2026-10-05',
  sale_date: '2026-10-05',
  currency: 'UAH',
  net_total: net,
  vat_total: net * 0.23,
  gross_total: net * 1.23,
  order_total: order * 1.23,
  vat_breakdown: [{ code: '23', net, vat: net * 0.23, gross: net * 1.23 }],
  buyer_id_type: 'NIP',
  buyer_nip: '5260250274',
  buyer_name: 'Klient',
  ...extra,
})
const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const save = async (id: string, date: unknown) => {
  const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ date }) }) as never, ctx(id))
  return r.status
}
const book = (company: object) => (db.tables.companies = [{ id: C, name: 'Firma', vat_payer: true, ...company }])
const account = async (month: string, nr: string) =>
  (await proposeEntries(C, month))
    .flatMap(e => e.lines)
    .filter(l => l.account_number === nr)
    .reduce((s, l) => s + (l.side === 'Ma' ? 1 : -1) * l.amount, 0)

beforeEach(() => {
  db = new ChaosDb()
  reg.value = { sales: [], purchases: [], taxDue: 0, taxDeductible: 0, warnings: [] }
  reg.rate = null
  book({ legal_form: 'spolka_zoo', tax_form: 'cit_9' })
})

describe('zamówienie opłacone w całości zaliczkami', () => {
  it('JDG: przed wpisaniem dnia ostrzeżenie bez przychodu, potem przychód w dniu wydania', async () => {
    book({ legal_form: 'jdg', tax_form: 'liniowy', accounting_records: 'kpir' })
    db.tables.sales_invoices = [zal('Z1', 4000, 10_000), zal('Z2', 6000, 10_000, { issue_date: '2026-11-05' })]
    const before = await buildKpirBook(C, 2026)
    expect(before.months.every(m => m.revenue === 0)).toBe(true)
    expect(before.warnings.join()).toContain('Z1 + Z2')
    expect(await (await GET({} as never, ctx('Z1'))).json()).toMatchObject({ paid_in_full: true, date: null })
    expect(await save('Z1', '2026-12-15')).toBe(200)
    const after = await buildKpirBook(C, 2026)
    expect(after.months.map(m => m.revenue).filter(Boolean)).toEqual([10_000])
    expect(after.months[11].revenue).toBe(10_000)
    expect(after.warnings.join()).not.toContain('bez faktury końcowej')
    // usunięcie dnia (z dowolnej zaliczki zamówienia) cofa przychód
    expect(await save('Z2', null)).toBe(200)
    expect((await buildKpirBook(C, 2026)).months[11].revenue).toBe(0)
  })
  it('zaliczka z 2025 r., wydanie w 2026 r.: przychód w 2026 r.', async () => {
    book({ legal_form: 'jdg', tax_form: 'liniowy', accounting_records: 'kpir' })
    db.tables.sales_invoices = [zal('Z', 5000, 5000, { issue_date: '2025-12-10', sale_date: '2025-12-10' })]
    await save('Z', '2026-01-08')
    expect((await buildKpirBook(C, 2025)).months.every(m => m.revenue === 0)).toBe(true)
    expect((await buildKpirBook(C, 2026)).months[0].revenue).toBe(5000)
  })
  it('spółka: 840 schodzi do zera, 700 w miesiącu wydania, to samo w rozliczeniu miesiąca i CIT', async () => {
    db.tables.sales_invoices = [zal('Z', 5000, 5000)]
    await save('Z', '2026-12-15')
    expect(await account('2026-12', '700')).toBe(5000)
    expect((await account('2026-10', '840')) + (await account('2026-12', '840'))).toBe(0)
    const s = await computeMonthState(C, '2026-12')
    expect(s.totals.revenue).toBe(5000)
    expect(s.totals.cit_ytd?.income).toBe(5000)
    expect((await computeMonthState(C, '2026-10')).totals.revenue).toBe(0)
  })
  it('euro: kurs sprzed dnia wydania, różnica kursowa osobno, dowód się bilansuje', async () => {
    db.tables.sales_invoices = [zal('Z', 1000, 1000, { currency: 'EUR', exchange_rate: 4.2 })]
    reg.rate = 4.3
    await save('Z', '2026-12-15')
    expect(await account('2026-12', '700')).toBe(4300)
    expect(await account('2026-12', '751-RK')).toBe(-100)
    for (const e of await proposeEntries(C, '2026-12')) expect(validateEntry(e)).toBeNull()
  })
  it('euro bez kursu NBP: brak przychodu i jasne ostrzeżenie zamiast szacunku', async () => {
    db.tables.sales_invoices = [zal('Z', 1000, 1000, { currency: 'EUR', exchange_rate: 4.2 })]
    await save('Z', '2026-12-10')
    const s = await computeMonthState(C, '2026-12')
    expect(s.totals.revenue).toBe(0)
    expect(s.warnings.join()).toContain('Nie udało się pobrać kursu')
    expect(await account('2026-12', '700')).toBe(0)
  })
  it('dwa takie same zamówienia jednego klienta to dwa osobne przychody', async () => {
    db.tables.sales_invoices = [zal('A', 5000, 5000), zal('B', 5000, 5000)]
    await save('A', '2026-11-15')
    expect(await account('2026-11', '700')).toBe(5000)
    expect(await account('2026-12', '700')).toBe(0)
  })
  it('zła data, przyszły dzień i niepełna zaliczka są odrzucane', async () => {
    db.tables.sales_invoices = [zal('Z', 5000, 5000), zal('P', 1000, 9000, { buyer_nip: '1' })]
    expect(await save('Z', '2026-02-30')).toBe(400)
    expect(await save('Z', '2999-01-01')).toBe(400)
    expect(await save('P', '2026-12-10')).toBe(409)
  })
  it('po wpisaniu dnia wydania faktura końcowa nie policzy przychodu drugi raz', async () => {
    const z = zal('Z', 5000, 5000)
    const ref = { id: 'Z', gross_total: z.gross_total, vat_breakdown: z.vat_breakdown }
    db.tables.sales_invoices = [z, { ...zal('R', 0, 5000), kind: 'ROZ', status: 'draft', advance_invoices: [ref] }]
    await save('Z', '2026-12-10')
    const run = vi.fn(async () => ({ ok: true }))
    expect(JSON.stringify(await issueWithAdvances('R', run))).toContain('Usuń dzień')
    expect(run).not.toHaveBeenCalled()
  })
})
