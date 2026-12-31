import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * (Fiscal Legal 16.12.2026, potwierdzone: art. 30 ust. 2 UoR): operacja z wyciągu w EUR/USD trafiała
 * do propozycji dekretu kwotą w walucie jako złotówki (1000 EUR → Wn 130 1000 грн). Do czasu obsługi kursów
 * i różnic kursowych taka operacja nie dostaje propozycji, a księgowa dostaje liczbę pominiętych.
 */

const tables: Record<string, Record<string, unknown>[]> = {}

function query(table: string) {
  const rows = () => tables[table] ?? []
  const q: Record<string, unknown> = {}
  const chain = () => q
  for (const m of ['select', 'eq', 'neq', 'gte', 'lte', 'in', 'not', 'is', 'order', 'lt', 'gt', 'or', 'limit', 'range'])
    q[m] = chain
  q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null })
  q.single = async () => ({ data: rows()[0] ?? null, error: null })
  q.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
    Promise.resolve({ data: rows(), error: null }).then(res, rej)
  return q
}

vi.mock('@/lib/supabase/server', () => ({
  createServiceRoleClient: () => ({ from: (t: string) => query(t), rpc: async () => ({ data: null, error: null }) }),
}))
vi.mock('@/lib/assets/server', () => ({ loadAssets: async () => [], monthlyBookTax: () => [] }))

import { isForeignCurrency, proposeEntries, type ProposeInfo } from '@/lib/gl/auto'

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k]
  tables.companies = [{ vat_payer: true }]
  tables.bank_transactions = [
    {
      id: 't-pln',
      booking_date: '2026-03-10',
      amount: 1230,
      currency: 'UAH',
      counterparty_name: 'A',
      title: 'FV 1',
      status: 'new',
      transfer_kind: null,
    },
    {
      id: 't-eur',
      booking_date: '2026-03-11',
      amount: 1000,
      currency: 'EUR',
      counterparty_name: 'B GmbH',
      title: 'INV 7',
      status: 'new',
      transfer_kind: null,
    },
    {
      id: 't-usd',
      booking_date: '2026-03-12',
      amount: -250,
      currency: 'usd',
      counterparty_name: 'C Inc',
      title: 'SaaS',
      status: 'new',
      transfer_kind: null,
    },
  ]
})

describe('wyciągi walutowe bez propozycji dekretu', () => {
  it('isForeignCurrency: UAH i brak waluty = hrywny, reszta = waluta obca', () => {
    expect(isForeignCurrency('UAH')).toBe(false)
    expect(isForeignCurrency(' uah ')).toBe(false)
    expect(isForeignCurrency(null)).toBe(false)
    expect(isForeignCurrency('')).toBe(false)
    expect(isForeignCurrency('EUR')).toBe(true)
    expect(isForeignCurrency('usd')).toBe(true)
  })

  it('operacje w EUR i USD nie trafiają na 130 jako złotówki; UAH bez zmian; licznik pominiętych', async () => {
    const info: ProposeInfo = { foreignBankSkipped: 0 }
    const out = await proposeEntries('c1', '2026-03', info)
    const bank = out.filter(e => e.source_key?.startsWith('bank:'))
    expect(bank.map(e => e.source_key)).toEqual(['bank:t-pln'])
    expect(bank[0].lines.find(l => l.account_number === '130')).toMatchObject({ side: 'Wn', amount: 1230 })
    expect(info.foreignBankSkipped).toBe(2)
  })

  it('bez obiektu info działa jak dotąd (ksef-diff)', async () => {
    const out = await proposeEntries('c1', '2026-03')
    expect(out.filter(e => e.source_key?.startsWith('bank:'))).toHaveLength(1)
  })
})
