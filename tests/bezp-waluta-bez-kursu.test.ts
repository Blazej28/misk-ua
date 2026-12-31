import { beforeEach, describe, expect, it, vi } from 'vitest'

// kwoty faktury w walucie obcej bez kursu nie mogą trafić do JPK_V7 jako złotówki,
// a plik JPK z takim dokumentem nie powstaje. Atrapa bazy, dane syntetyczne.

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
import { generateJpk } from '@/lib/jpk/jpk-service'

const usdPurchase = (over: Row = {}) => ({
  id: 'p1',
  ksef_number: 'KS-1',
  invoice_number: 'INV-USD-1',
  issue_date: '2026-12-02',
  booking_date: '2026-12-03',
  seller_nip: '5260250274',
  seller_name: 'Dostawca',
  net_amount: 1000,
  vat_amount: 230,
  // kolumny wyliczane w bazie: bez kursu = kwota w USD (kurs 1)
  net_pln: 1000,
  vat_pln: 230,
  exchange_rate: null,
  currency: 'USD',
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

describe('JPK_V7 – dokument walutowy bez kursu', () => {
  it('zakup w USD bez kursu i bez XML: K_42/K_43 = 0, nie 1000/230 „złotych”', async () => {
    DATA['ksef_imported_invoices:Subject2'] = [usdPurchase()]
    const r = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(r.purchaseTotals.K_42 ?? 0).toBe(0)
    expect(r.purchaseTotals.K_43 ?? 0).toBe(0)
    expect(r.purchases[0].warnings.join(' ')).toMatch(/без курсу/)
  })

  it('zakup w USD z kursem: kwoty w PLN z kolumn przeliczonych', async () => {
    DATA['ksef_imported_invoices:Subject2'] = [usdPurchase({ exchange_rate: 4, net_pln: 4000, vat_pln: 920 })]
    const r = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(r.purchaseTotals.K_42).toBe(4000)
    expect(r.purchaseTotals.K_43).toBe(920)
  })

  it('sprzedaż z KSeF w EUR bez kursu i bez XML: K_19/K_20 = 0', async () => {
    DATA['ksef_imported_invoices:Subject1'] = [
      {
        id: 's1',
        ksef_number: 'KS-S1',
        invoice_number: 'S/1',
        issue_date: '2026-12-05',
        buyer_nip: '5260250274',
        buyer_name: 'Nabywca',
        net_amount: 500,
        vat_amount: 115,
        net_pln: 500,
        vat_pln: 115,
        exchange_rate: null,
        currency: 'EUR',
        xml_content: null,
        review_status: null,
      },
    ]
    const r = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(r.salesTotals.K_19 ?? 0).toBe(0)
    expect(r.salesTotals.K_20 ?? 0).toBe(0)
  })

  it('plik JPK nie powstaje, gdy w ewidencji jest dokument walutowy bez kursu', async () => {
    DATA.invoice_settings = [{ jpk_period: 'M', jpk_tax_office: '1471', jpk_email: 'jpk@example.test' }]
    DATA.companies = [{ name: 'Firma Testowa', nip: '5260250274' }]
    DATA['ksef_imported_invoices:Subject2'] = [usdPurchase()]
    const r = await generateJpk({ companyId: 'co-test', year: 2026, month: 12, purpose: 1 })
    expect('errors' in r && r.errors?.join(' ')).toMatch(/INV-USD-1/)
    expect(inserted).toHaveLength(0)
  })
})
