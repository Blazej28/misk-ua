import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// (B2, potwierdzone 16.12.2026): VAT z faktury zakupu odlicza się najwcześniej w okresie jej otrzymania
// (art. 86 ust. 10b pkt 1 VAT); faktura z KSeF jest otrzymana w dniu nadania numeru KSeF. Atrapa bazy, dane syntetyczne.

type Row = Record<string, unknown>
const DATA: Record<string, Row[]> = {}
const inserted: Row[] = []
const key = (t: string, f: Record<string, unknown>) =>
  t === 'ksef_imported_invoices' ? `${t}:${String(f.subject_type)}` : t

function builder(table: string) {
  const filters: Record<string, unknown> = {}
  let single = false
  let insert = false
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'then')
          return (res: (v: unknown) => void) => {
            if (insert) return res({ data: { id: 'jpk-1' }, error: null })
            const rows = DATA[key(table, filters)] ?? []
            res({ data: single ? (rows[0] ?? null) : rows, error: null })
          }
        if (prop === '__table') return table
        if (prop === '__filters') return filters
        return (...args: unknown[]) => {
          if (prop === 'eq') filters[String(args[0])] = args[1]
          if (prop === 'maybeSingle' || prop === 'single') single = true
          if (prop === 'insert') {
            insert = true
            inserted.push(args[0] as Row)
          }
          return chain
        }
      },
    },
  )
  return chain
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => builder(t) }) }))
vi.mock('@/lib/ksef/exchange-rates', () => ({
  ensureKsefExchangeRatesQuietly: async () => {},
  ensureKsefExchangeRates: async () => ({ filled: 0, failed: 0 }),
}))
vi.mock('@/lib/cash-register/server', () => ({ loadCashReports: async () => ({ reports: [] }) }))
vi.mock('@/lib/supabase/fetch-all', () => ({
  chunks: <T>(l: T[], n = 200) => {
    const out: T[][] = []
    for (let i = 0; i < l.length; i += n) out.push(l.slice(i, i + n))
    return out
  },
  fetchAll: async (fn: (a: number, b: number) => unknown) => {
    const q = fn(0, 999) as { __table: string; __filters: Record<string, unknown> }
    return DATA[key(q.__table, q.__filters)] ?? []
  },
}))

import { buildVatRegister } from '@/lib/jpk/vat-register'
import { vatDeductDay } from '@/lib/closing/tax-dates'

const purchase = (over: Row = {}) => ({
  id: 'p1',
  ksef_number: '5260250274-20270104-ABCDEF123456-01',
  invoice_number: 'FV 30/12/2026',
  issue_date: '2026-12-30',
  sale_date: '2026-12-30',
  acquisition_date: '2027-01-04T09:15:00Z',
  booking_date: '2026-12-30',
  seller_nip: '5260250274',
  seller_name: 'Dostawca',
  net_amount: 1000,
  vat_amount: 230,
  net_pln: 1000,
  vat_pln: 230,
  exchange_rate: null,
  currency: 'PLN',
  xml_content: null,
  kpir_category: 'goods',
  vat_deduction: '100',
  origin: 'ksef',
  ...over,
})

beforeEach(() => {
  for (const k of Object.keys(DATA)) delete DATA[k]
  inserted.length = 0
})

describe('VAT naliczony w miesiącu otrzymania faktury z KSeF', () => {
  it.skipIf(IS_UA)(
    'faktura z 30.12.2026, numer KSeF 4.01.2027: nie w JPK za grudzień, tylko za styczeń, z uwagą',
    async () => {
      DATA['ksef_imported_invoices:Subject2'] = [purchase()]
      const dec = await buildVatRegister('co-test', 2026, 12, 'sale')
      expect(dec.purchaseTotals.K_43 ?? 0).toBe(0)
      const jan = await buildVatRegister('co-test', 2027, 1, 'sale')
      expect(jan.purchaseTotals.K_42).toBe(1000)
      expect(jan.purchaseTotals.K_43).toBe(230)
      expect(jan.purchases[0].warnings.join(' ')).toMatch(/miesiącu otrzymania faktury z KSeF \(2027-01-04\)/)
    },
  )

  it.skipIf(IS_UA)('numer KSeF w tym samym miesiącu: bez zmian', async () => {
    DATA['ksef_imported_invoices:Subject2'] = [purchase({ acquisition_date: '2026-12-30T12:00:00Z' })]
    const dec = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(dec.purchaseTotals.K_43).toBe(230)
    expect(dec.purchases[0].warnings.join(' ')).not.toMatch(/otrzymania/)
  })

  it.skipIf(IS_UA)('faktura spoza KSeF (zdjęcie) – wg daty księgowania, bo mogła dotrzeć wcześniej', async () => {
    DATA['ksef_imported_invoices:Subject2'] = [purchase({ origin: 'photo' })]
    const dec = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(dec.purchaseTotals.K_43).toBe(230)
  })

  it.skipIf(IS_UA)('odliczenie przesunięte przez księgową na późniejszy miesiąc zostaje w tym miesiącu', async () => {
    DATA['ksef_imported_invoices:Subject2'] = [purchase({ booking_date: '2027-02-01' })]
    const feb = await buildVatRegister('co-test', 2027, 2, 'sale')
    expect(feb.purchaseTotals.K_43).toBe(230)
    const jan = await buildVatRegister('co-test', 2027, 1, 'sale')
    expect(jan.purchaseTotals.K_43 ?? 0).toBe(0)
  })

  it('Pulpit (vatDeductDay) liczy tak samo jak JPK', () => {
    expect(vatDeductDay({ ...purchase(), booking_type: 'cost' } as never)).toBe('2027-01-04')
    expect(vatDeductDay({ ...purchase({ origin: 'photo' }), booking_type: 'cost' } as never)).toBe('2026-12-30')
  })
})
