import { describe, expect, it } from 'vitest'
import { invoiceItemsProblem } from '@/lib/invoicing/item-consistency'

// Korekta po przerwanym zapisie: nagłówek z pełną kwotą, a w bazie tylko część pozycji. Kwoty syntetyczne.
const after = (net: number, gross: number) => ({ is_before: false, net, gross })
const before = (net: number, gross: number) => ({ is_before: true, net, gross })
const kor = (over: object = {}) => ({
  kind: 'KOR',
  correction_type: 'amount',
  net_total: 200,
  gross_total: 246,
  ...over,
})

describe('zgodność pozycji korekty z jej kwotą', () => {
  it('komplet pozycji przechodzi, brakująca „po” albo „przed” nie', () => {
    const full = [before(100, 123), before(100, 123), after(200, 246), after(200, 246)]
    expect(invoiceItemsProblem(kor(), full)).toBeNull()
    expect(invoiceItemsProblem(kor(), full.slice(0, 3))).toMatch(/nie zgadza się/)
    expect(invoiceItemsProblem(kor(), full.slice(1))).toMatch(/nie zgadza się/)
    expect(invoiceItemsProblem(kor(), [])).toMatch(/nie ma żadnej pozycji/)
  })

  it('zmniejszenie do zera, korekta bez pozycji „przed” i korekta danych', () => {
    expect(invoiceItemsProblem(kor({ net_total: -100, gross_total: -123 }), [before(100, 123), after(0, 0)])).toBeNull()
    expect(invoiceItemsProblem(kor(), [after(200, 246)])).toBeNull()
    expect(invoiceItemsProblem(kor({ correction_type: 'non_amount', net_total: 0, gross_total: 0 }), [])).toBeNull()
  })

  it('korekta zaliczki: pozycje to zamówienie, kwota korekty to różnica zaliczek', () => {
    const inv = kor({ kind: 'KOR_ZAL', net_total: -50, gross_total: -61.5, order_total: 1230 })
    expect(invoiceItemsProblem(inv, [before(2000, 2460), after(1000, 1230)])).toBeNull()
    expect(invoiceItemsProblem(inv, [before(2000, 2460), after(500, 615)])).toMatch(/nie zgadza się/)
  })

  it('korekta faktury końcowej: zamówienie po korekcie i różnica', () => {
    const inv = kor({ kind: 'KOR_ROZ', net_total: -1000, gross_total: -1230, order_total: 1230 })
    expect(invoiceItemsProblem(inv, [before(2000, 2460), after(1000, 1230)])).toBeNull()
    expect(invoiceItemsProblem(inv, [after(1000, 1230)])).toMatch(/nie zgadza się/)
  })

  it('faktura z innego programu: grosze zaokrągleń przechodzą, brak pozycji nie', () => {
    // 3,41 + 0,79 = 4,20 w tamtym programie, a z pozycji wychodzi 4,19
    const inv = kor({ net_total: -3.41, gross_total: -4.2, corrected_ksef_number: 'X' })
    expect(invoiceItemsProblem(inv, [before(3.41, 4.19), after(0, 0)])).toBeNull()
    expect(invoiceItemsProblem({ ...inv, corrected_invoice_id: 'f1' }, [before(3.41, 4.19)])).toMatch(/nie zgadza/)
    const big = kor({ corrected_ksef_number: 'X' })
    expect(invoiceItemsProblem(big, [before(100, 123), after(200, 246)])).toMatch(/nie zgadza się/)
  })
})
