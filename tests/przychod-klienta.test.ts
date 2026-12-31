import { describe, expect, it } from 'vitest'
import { attributeRevenue, revenueBasis, type RevenueInvoice } from '@/lib/office/client-revenue-core'

// Product & Billing 22.12.2026, BIL-06: marża klienta z faktycznie wystawionych faktur biura.
const clients = [
  { id: 'K', nip: '526-025-09-95' },
  { id: 'L', nip: '7010000002' },
]
let n = 0
const inv = (over: Partial<RevenueInvoice>): RevenueInvoice => ({
  id: `i${++n}`,
  number: `FV/${n}`,
  kind: 'VAT',
  net_pln: 500,
  sale_date: '2026-11-30',
  issue_date: '2026-12-01',
  buyer_nip: '5260250995',
  corrected_invoice_id: null,
  service_client_id: null,
  service_months: null,
  ...over,
})
const linked = (months: string[], over: Partial<RevenueInvoice> = {}) =>
  inv({ service_client_id: 'K', service_months: months, ...over })

describe('attributeRevenue', () => {
  it('faktura bez powiązania: po NIP nabywcy i miesiącu sprzedaży, a bez daty sprzedaży – wystawienia', () => {
    const list = [inv({}), inv({ sale_date: '2026-12-01' }), inv({ sale_date: null }), inv({ buyer_nip: '111' })]
    expect(attributeRevenue(clients, list, '2026-11')).toMatchObject({ K: { net: 500, linked: false } })
    expect(attributeRevenue(clients, list, '2026-12').K.net).toBe(1000)
  })

  it('faktura powiązana liczy się do miesiąca obsługi, a nie sprzedaży', () => {
    const list = [linked(['2026-10'])]
    expect(attributeRevenue(clients, list, '2026-11')).toEqual({})
    expect(attributeRevenue(clients, list, '2026-10').K).toMatchObject({ net: 500, linked: true })
  })

  it('faktura kwartalna dzieli się po równo na miesiące', () => {
    const list = [linked(['2026-09', '2026-10', '2026-11'], { net_pln: 1000 })]
    expect(attributeRevenue(clients, list, '2026-10').K.net).toBe(333.33)
  })

  it('korekta i korekta korekty idą za poprawianą fakturą, także wystawione później i w innej kolejności', () => {
    const first = linked(['2026-11'], { id: 'F' })
    const kor2 = inv({ id: 'K2', kind: 'KOR', net_pln: 50, corrected_invoice_id: 'K1', sale_date: '2027-02-01' })
    const kor1 = inv({ id: 'K1', kind: 'KOR', net_pln: -200, corrected_invoice_id: 'F', sale_date: '2027-01-15' })
    expect(attributeRevenue(clients, [kor2, kor1, first], '2026-11').K.net).toBe(350)
    expect(attributeRevenue(clients, [kor2, kor1, first], '2027-01')).toEqual({})
  })

  it('korekta faktury spoza programu liczy się w miesiącu sprzedaży', () => {
    expect(attributeRevenue(clients, [inv({ kind: 'KOR', net_pln: -80 })], '2026-11').K.net).toBe(-80)
  })

  it('ta sama faktura podana dwa razy liczy się raz', () => {
    const f = inv({})
    expect(attributeRevenue(clients, [f, f], '2026-11').K).toMatchObject({ net: 500, invoices: [{ id: f.id }] })
  })
})

describe('revenueBasis', () => {
  const basis = (fee: number | null, net: number | null, isLinked = false, month = '2026-11') =>
    revenueBasis(fee, net === null ? undefined : { net, linked: isLinked }, month, '2026-12')

  it('bez faktury: opłata miesięczna, a bez opłaty nic', () => {
    expect(basis(800, null)).toEqual({ amount: 800, source: 'fee' })
    expect(basis(null, null)).toEqual({ amount: null, source: null })
  })

  it('faktura za ten miesiąc wygrywa z opłatą, także niższa i wyzerowana korektą', () => {
    expect(basis(800, 500, true)).toEqual({ amount: 500, source: 'invoices' })
    expect(basis(800, 0, true)).toEqual({ amount: 0, source: 'invoices' })
  })

  it('drobna faktura bez powiązania nie zastępuje opłaty w poprzednim miesiącu, a w starszym już tak', () => {
    expect(basis(800, 100)).toEqual({ amount: 800, source: 'fee' })
    expect(basis(800, 900)).toEqual({ amount: 900, source: 'invoices' })
    expect(basis(null, 100)).toEqual({ amount: 100, source: 'invoices' })
    expect(basis(800, 100, false, '2026-10')).toEqual({ amount: 100, source: 'invoices' })
  })
})
