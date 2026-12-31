import { beforeEach, describe, expect, it, vi } from 'vitest'

// Liczba pytań do bazy przy automatycznym rozliczaniu wyciągów (30.12.2026: po 12 tys. pytań o najstarszą i najnowszą
// operację, 26 tys. pytań o cofnięte dopasowania i 16 tys. odczytów wszystkich operacji firmy).
type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
let calls: { table: string; op: string; cols: string; filters: string[] }[] = []
let failSelect: (cols: string) => string | null = () => null

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({
    rpc: async () => ({ data: [], error: null }),
    from: (table: string) => {
      const call = { table, op: 'select', cols: '', filters: [] as string[] }
      calls.push(call)
      let rows = [...(tables[table] ?? [])]
      const keep = (name: string, fn: (r: Row) => boolean) => {
        call.filters.push(name)
        rows = rows.filter(fn)
        return q
      }
      const q: Record<string, unknown> = {
        select: (c: string) => ((call.cols = c), q),
        update: () => ((call.op = 'update'), q),
        eq: (k: string, v: unknown) => keep(`eq:${k}`, r => r[k] === v),
        in: (k: string, v: unknown[]) => keep(`in:${k}`, r => v.includes(r[k])),
        is: (k: string) => keep(`is:${k}`, r => r[k] == null),
        not: () => q,
        ilike: () => q,
        gt: (k: string, v: string) => keep(`gt:${k}`, r => (r[k] as string) > v),
        gte: (k: string, v: string) => keep(`gte:${k}`, r => (r[k] as string) >= v),
        lte: (k: string, v: string) => keep(`lte:${k}`, r => (r[k] as string) <= v),
        order: (k: string, o?: { ascending?: boolean }) => {
          call.filters.push(`order:${k}`)
          if (k === 'booking_date' || k === 'id')
            rows.sort((a, b) => String(a[k]).localeCompare(String(b[k])) * (o?.ascending === false ? -1 : 1))
          return q
        },
        limit: (n: number) => ((rows = rows.slice(0, n)), q),
        range: (a: number, b: number) => ((rows = rows.slice(a, b + 1)), q),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => {
          const error = call.op === 'select' ? failSelect(call.cols) : null
          return res(error ? { data: null, error: { message: error } } : { data: rows, error: null })
        },
      }
      return q
    },
  }),
}))
vi.mock('@/lib/bank/purchase', () => ({ applyPurchaseMatch: vi.fn(), openPurchaseInvoices: async () => [] }))
vi.mock('@/lib/bank/matching', () => ({
  openInvoices: async () => [],
  autoPick: () => null,
  applyMatch: vi.fn(),
  markAutoMatched: async () => {},
}))
vi.mock('@/lib/bank/prepaid', () => ({
  detectTopUps: async () => new Set<string>(),
  settleCompanyPrepaid: async () => ({ settled: 0 }),
}))
vi.mock('@/lib/financing/store', () => ({ autoPinFinancing: async () => 0 }))
vi.mock('@/lib/ksef/not-mine-server', () => ({ askOwnPurchase: async () => {} }))

const bank = (cols?: (c: string) => boolean) =>
  calls.filter(c => c.table === 'bank_transactions' && c.op === 'select' && (!cols || cols(c.cols)))
const invoice = (id: string, company_id: string, paid_at: string) => ({
  id,
  company_id,
  subject_type: 'Subject2',
  gross_amount: 100,
  currency: 'PLN',
  paid_at,
  refund_status: 'to_refund',
})
const tx = (id: string, company_id: string, booking_date: string, extra: Row = {}) => ({
  id,
  company_id,
  booking_date,
  amount: -5,
  currency: 'PLN',
  status: 'new',
  matched_amount: 0,
  title: '',
  ...extra,
})

beforeEach(() => {
  tables = {}
  calls = []
  failSelect = () => null
})

describe('karty „do zwrotu”: ponowne sprawdzenie', () => {
  it('zakres dat wyciągu pobiera raz na firmę, a nie przy każdej fakturze', async () => {
    tables.bank_transactions = [tx('t1', 'A', '2026-01-01'), tx('t2', 'A', '2026-12-01')]
    tables.ksef_imported_invoices = Array.from({ length: 40 }, (_, i) => invoice(`f${i}`, 'A', '2026-06-10'))
    const { recheckSpotRefunds } = await import('@/lib/invoicing/paid-on-spot')
    const r = await recheckSpotRefunds()
    expect(r).toEqual({ checked: 40, found: 0, toRefund: 40 })
    expect(bank(c => c === 'booking_date')).toHaveLength(2)
  })

  it('bez wyciągu z tego okresu nie szuka wydatku, a wynik jest ten sam', async () => {
    tables.bank_transactions = [tx('t1', 'A', '2026-01-01'), tx('t2', 'A', '2026-02-01')]
    tables.ksef_imported_invoices = [
      ...Array.from({ length: 10 }, (_, i) => invoice(`a${i}`, 'A', '2026-06-10')),
      ...Array.from({ length: 10 }, (_, i) => invoice(`b${i}`, 'B', '2026-06-10')),
    ]
    const { recheckSpotRefunds } = await import('@/lib/invoicing/paid-on-spot')
    const r = await recheckSpotRefunds()
    expect(r).toEqual({ checked: 20, found: 0, toRefund: 0 })
    expect(bank()).toHaveLength(4) // tylko najstarsza i najnowsza operacja dwóch firm
    expect(calls.filter(c => c.op === 'update')).toHaveLength(20) // „do zwrotu” → „brak wyciągu”
  })

  it('znajduje wydatek na skraju wyciągu', async () => {
    tables.bank_transactions = [tx('t1', 'A', '2026-06-12', { amount: -100 })]
    tables.ksef_imported_invoices = [invoice('f', 'A', '2026-06-10')]
    const { recheckSpotRefunds } = await import('@/lib/invoicing/paid-on-spot')
    expect(await recheckSpotRefunds()).toMatchObject({ found: 1 })
  })

  it('błąd odczytu zakresu nie zostaje na cały przebieg i nie pomija szukania wydatku', async () => {
    tables.bank_transactions = [tx('t1', 'A', '2026-06-12', { amount: -100 })]
    tables.ksef_imported_invoices = [invoice('f', 'A', '2026-06-10')]
    failSelect = c => (c === 'booking_date' ? 'timeout' : null)
    const { recheckSpotRefunds } = await import('@/lib/invoicing/paid-on-spot')
    expect(await recheckSpotRefunds()).toMatchObject({ found: 1 })
  })
})

describe('ponowne dopasowanie operacji', () => {
  const many = () =>
    Array.from({ length: 900 }, (_, i) => tx(`t${i}`, 'A', '2026-06-10', { auto_match_blocked: i % 9 === 0 }))

  it('cofnięte dopasowania czyta razem z listą: jedno pytanie zamiast czterech', async () => {
    tables.bank_transactions = many()
    const { rematchUnmatched } = await import('@/lib/bank/save')
    const r = await rematchUnmatched('A', null, { sync: false })
    expect(r.checked).toBe(800)
    expect(bank()).toHaveLength(1)
  })

  it('baza bez kolumny auto_match_blocked: działa jak dotąd', async () => {
    tables.bank_transactions = many().map(r => ({ ...r, auto_match_blocked: undefined }))
    failSelect = c => (c.includes('auto_match_blocked') ? 'column auto_match_blocked does not exist' : null)
    const { rematchUnmatched } = await import('@/lib/bank/save')
    expect((await rematchUnmatched('A', null, { sync: false })).checked).toBe(900)
  })

  it('przelewy własne: każda firma dokładnie raz na 6 godzin', async () => {
    const { transferSyncDue } = await import('@/lib/bank/save')
    for (const id of ['A', 'firma-2', '7b1c9c1e-0000-4000-8000-000000000001']) {
      const due = Array.from({ length: 24 }, (_, h) => transferSyncDue(id, h * 3_600_000)).filter(Boolean)
      expect(due).toHaveLength(4)
    }
  })

  it('bez zmian w przelewach własnych oddaje wczytane operacje (ekran rachunków nie pobiera ich drugi raz)', async () => {
    tables.bank_transactions = [tx('t1', 'A', '2026-06-10')]
    const { syncCompanyAccounts } = await import('@/lib/bank/own-accounts')
    const r = await syncCompanyAccounts('A')
    expect(r.changed).toBe(0)
    expect(r.txs).toHaveLength(1)
    expect(bank()).toHaveLength(1)
  })

  it('wczytuje całą historię firmy stronami po id, bez powtórzeń i bez OFFSET', async () => {
    tables.bank_transactions = Array.from({ length: 2500 }, (_, i) =>
      tx(`t${String(i).padStart(5, '0')}`, 'A', '2026-06-10'),
    )
    const { loadTxs } = await import('@/lib/bank/own-accounts')
    const { createServiceRoleClient } = await import('@/lib/supabase/server')
    const all = await loadTxs(createServiceRoleClient(), 'A')
    expect(new Set(all.map(t => t.id)).size).toBe(2500)
    expect(bank()).toHaveLength(3)
  })
})
