import { beforeEach, describe, expect, it, vi } from 'vitest'

// Audyt 29.12.2026, PERF-01: księga czyta wszystkie korekty i zapisy ręczne (PostgREST oddaje najwyżej 1000 wierszy),
// a błąd odczytu przerywa liczenie zamiast dać księgę bez korekt.

const { db, fail, client } = vi.hoisted(() => {
  type Row = Record<string, unknown>
  const db: Record<string, Row[]> = {}
  const fail = new Set<string>()
  const from = (t: string) => {
    let rows = db[t] ?? []
    let a = 0
    let b = Infinity
    const q: Record<string, unknown> = {}
    const run = () =>
      fail.has(t)
        ? { data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } }
        : { data: rows.slice(a, Math.min(b, a + 1000)), error: null }
    // Pozostałe filtry nie zawężają: dane testu należą do jednej firmy i jednego roku
    for (const m of ['select', 'order', 'or', 'filter', 'in', 'is', 'not', 'neq', 'gte', 'lte', 'gt', 'lt', 'ilike'])
      q[m] = () => q
    q.eq = (c: string, v: unknown) => {
      rows = rows.filter(r => !(c in r) || r[c] === v)
      return q
    }
    q.range = (x: number, y: number) => {
      a = x
      b = y + 1
      return q
    }
    q.limit = (n: number) => {
      b = a + n
      return q
    }
    q.maybeSingle = q.single = async () => {
      const r = run()
      return { ...r, data: r.data?.[0] ?? null }
    }
    q.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, ko)
    return q
  }
  return { db, fail, client: { from, rpc: async () => ({ data: null, error: null }) } }
})
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => client }))
vi.mock('@/lib/ksef/exchange-rates', () => ({
  ensureKsefExchangeRatesQuietly: async () => null,
  ensureKsefExchangeRates: async () => null,
}))
vi.mock('@/lib/cash-register/server', () => ({ loadCashReports: async () => ({ reports: [] }) }))
vi.mock('@/lib/assets/server', async o => ({
  ...((await o()) as object),
  loadAssets: async () => ({ assets: [], ready: true }),
}))
vi.mock('@/lib/hr/payroll-cost', async o => ({ ...((await o()) as object), loadPayrollCosts: async () => [] }))

import { buildKpirBook } from '@/lib/kpir/book'

beforeEach(() => {
  for (const k in db) delete db[k]
  fail.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.companies = [{ id: 'c', name: 'T', nip: '1', tax_form: 'ryczalt', vat_payer: true, ryczalt_rate: 8.5 }]
  db.sales_invoices = Array.from({ length: 1500 }, (_, i) => ({
    id: `s${i}`,
    company_id: 'c',
    kind: 'VAT',
    status: 'issued',
    number: `F/${i}`,
    issue_date: '2026-05-10',
    sale_date: '2026-05-10',
    currency: 'UAH',
    net_total: 100,
    gross_total: 123,
  }))
  db.kpir_overrides = db.sales_invoices.map(s => ({
    company_id: 'c',
    source_key: `sale:${s.id}`,
    excluded: false,
    ryczalt_rate: 3,
  }))
  db.kpir_entries = Array.from({ length: 1200 }, (_, i) => ({
    id: `m${i}`,
    company_id: 'c',
    entry_date: '2026-06-01',
    doc_number: `R/${i}`,
    k7: 10,
    rate: 3,
  }))
})

describe('księga przy ponad 1000 korekt i zapisów ręcznych', () => {
  it('każda faktura ma stawkę z korekty, a każdy zapis ręczny jest w księdze', async () => {
    const { rows } = await buildKpirBook('c', 2026)
    expect(rows.filter(r => r.key.startsWith('sale:') && r.rate === 3)).toHaveLength(1500)
    expect(rows.filter(r => r.source === 'reczny')).toHaveLength(1200)
  })

  it.each(['pit_settings', 'kpir_overrides', 'kpir_entries', 'kpir_inventories'])(
    'błąd odczytu %s przerywa liczenie księgi',
    async table => {
      fail.add(table)
      await expect(buildKpirBook('c', 2026)).rejects.toThrow('statement timeout')
    },
  )
})
