import { beforeEach, describe, expect, it, vi } from 'vitest'

// zakup z odwrotnym obciążeniem daje w JPK_V7 VAT należny (samonaliczenie) i naliczony.
// Atrapa bazy, dane syntetyczne.

type Row = Record<string, unknown>
const DATA: Record<string, Row[]> = {}
const key = (t: string, f: Record<string, unknown>) =>
  t === 'ksef_imported_invoices' ? `${t}:${String(f.subject_type)}` : t

function builder(table: string) {
  const filters: Record<string, unknown> = {}
  const chain: Record<string, unknown> = new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (prop === 'then')
          return (res: (v: unknown) => void) => res({ data: DATA[key(table, filters)] ?? [], error: null })
        if (prop === '__table') return table
        if (prop === '__filters') return filters
        return (...args: unknown[]) => {
          if (prop === 'eq') filters[String(args[0])] = args[1]
          return chain
        }
      },
    },
  )
  return chain
}

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({ from: (t: string) => builder(t) }) }))
vi.mock('@/lib/ksef/exchange-rates', () => ({ ensureKsefExchangeRatesQuietly: async () => {} }))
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
import { buildPurchaseXml, makeLine, type PurchaseReading } from '@/lib/documents/photo-purchase-core'

const purchase = (over: Row) => ({
  id: 'p1',
  ksef_number: 'ZDJ-1',
  invoice_number: 'IE-2026-1',
  issue_date: '2026-12-02',
  booking_date: '2026-12-03',
  acquisition_date: null,
  seller_nip: null,
  seller_name: 'Reklamy Ireland Ltd',
  net_amount: 1000,
  vat_amount: 0,
  net_pln: 4250,
  vat_pln: 0,
  exchange_rate: 4.25,
  currency: 'EUR',
  kpir_category: null,
  vat_deduction: null,
  origin: 'photo',
  ...over,
})

const reading = (reverseCharge: boolean): PurchaseReading =>
  ({
    kind: 'invoice',
    number: 'IE-2026-1',
    issueDate: '2026-12-02',
    saleDate: '2026-12-02',
    dueDate: null,
    sellerName: 'Reklamy Ireland Ltd',
    sellerNip: null,
    sellerAddress: 'Dublin',
    sellerCountry: 'IE',
    sellerVatId: 'IE6388047V',
    foreign: true,
    reverseCharge,
    buyerName: 'Firma Testowa',
    buyerNip: '5260250274',
    paymentMethod: 'card',
    paid: true,
    paidDate: '2026-12-02',
    lines: [makeLine({ name: 'Reklama online', quantity: 1, rate: 'np', value: 1000, prices: 'gross' })!],
    net: 1000,
    vat: 0,
    gross: 1000,
    currency: 'EUR',
    summary: 'Reklama online',
  }) as PurchaseReading

beforeEach(() => {
  for (const k of Object.keys(DATA)) delete DATA[k]
})

describe('samonaliczenie VAT w JPK_V7', () => {
  it('usługa od sprzedawcy z UE z odwrotnym obciążeniem (1000 EUR × 4,25): K_29/K_30 i K_42/K_43', async () => {
    const xml = buildPurchaseXml(reading(true), { name: 'Firma Testowa', nip: '5260250274' })
    expect(xml).toContain('<P_18>1</P_18>')
    DATA['ksef_imported_invoices:Subject2'] = [purchase({ xml_content: xml })]
    const r = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(r.salesTotals.K_29).toBe(4250)
    expect(r.salesTotals.K_30).toBe(850)
    expect(r.purchaseTotals.K_42).toBe(4250)
    expect(r.purchaseTotals.K_43).toBe(850)
    expect(r.taxDue).toBe(850)
    expect(r.taxDeductible).toBe(850)
    expect(r.sales[0].country).toBe('IE')
  })

  it('zakup krajowy z pozycjami „oo” (P_13_10): K_31/K_32', async () => {
    const xml =
      '<Faktura><Podmiot1><DaneIdentyfikacyjne><NIP>5260250274</NIP><Nazwa>Hurtownia</Nazwa></DaneIdentyfikacyjne></Podmiot1>' +
      '<Fa><KodWaluty>UAH</KodWaluty><P_1>2026-12-02</P_1><P_2>FV/1</P_2><P_13_10>1000</P_13_10><P_15>1000</P_15>' +
      '<Adnotacje><P_18>1</P_18></Adnotacje><RodzajFaktury>VAT</RodzajFaktury></Fa></Faktura>'
    DATA['ksef_imported_invoices:Subject2'] = [
      purchase({
        ksef_number: 'KSEF-1',
        origin: 'ksef',
        seller_nip: '5260250274',
        currency: 'UAH',
        exchange_rate: null,
        net_pln: 1000,
        xml_content: xml,
      }),
    ]
    const r = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(r.salesTotals.K_31).toBe(1000)
    expect(r.salesTotals.K_32).toBe(200)
    expect(r.purchaseTotals.K_43).toBe(200)
  })

  it('zakup bez odwrotnego obciążenia: bez samonaliczenia', async () => {
    const xml = buildPurchaseXml(reading(false), { name: 'Firma Testowa', nip: '5260250274' })
    expect(xml).not.toContain('<P_18>')
    DATA['ksef_imported_invoices:Subject2'] = [purchase({ xml_content: xml })]
    const r = await buildVatRegister('co-test', 2026, 12, 'sale')
    expect(r.sales).toHaveLength(0)
    expect(r.purchaseTotals.K_43 ?? 0).toBe(0)
  })
})
