import { describe, expect, it } from 'vitest'
import {
  billedDays,
  freeQty,
  lateDays,
  pricedLines,
  rentalTotals,
  type Booking,
  type RentalLine,
} from '@/lib/equipment-rental/core'
import { moduleForPath } from '@/lib/modules'

const line = (x: Partial<RentalLine> = {}): RentalLine => ({
  item_id: 'z',
  name: 'Zagęszczarka',
  qty: 1,
  price: 100,
  per: 'day',
  vat_rate: '23',
  ...x,
})
const period = {
  date_from: '2026-12-01',
  date_to: '2026-12-05',
  issued_on: null,
  returned_on: null,
  day_count: 'each' as const,
  days: null,
}
const booking = (x: Partial<Booking>): Booking => ({
  id: 'b',
  number: 'WY/1/2026',
  status: 'reserved',
  date_from: '2026-12-10',
  date_to: '2026-12-12',
  issued_on: null,
  lines: [line()],
  ...x,
})
const today = '2026-12-01'

describe('wypożyczalnia sprzętu', () => {
  it('dni: z dniem zwrotu, doby, rzeczywisty zwrot i liczba wpisana ręcznie', () => {
    expect(billedDays(period)).toBe(5)
    expect(billedDays({ ...period, day_count: 'night' })).toBe(4)
    expect(billedDays({ ...period, date_to: '2026-12-01', day_count: 'night' })).toBe(1)
    expect(billedDays({ ...period, issued_on: '2026-12-02', returned_on: '2026-12-08' })).toBe(7)
    expect(billedDays({ ...period, days: 3 })).toBe(3)
  })
  it('kwota: stawka × dni × sztuki plus opłata jednorazowa', () => {
    const r = {
      ...period,
      price_mode: 'net' as const,
      lines: [line({ qty: 2 }), line({ item_id: null, name: 'Transport', price: 50, per: 'once' })],
    }
    expect(pricedLines(r).map(l => l.days)).toEqual([5, 1])
    expect(rentalTotals(r)).toMatchObject({ net: 1050, gross: 1291.5 })
  })
  it('wolne sztuki: liczy się najgorszy dzień, a w dniu zwrotu sprzęt jest wolny', () => {
    const item = { id: 'z', qty: 2 }
    const list = [
      booking({ id: 'a', date_from: '2026-12-10', date_to: '2026-12-12' }),
      booking({ id: 'b', date_from: '2026-12-12', date_to: '2026-12-14', lines: [line({ qty: 2 })] }),
    ]
    expect(freeQty(item, list, '2026-12-09', '2026-12-12', today).free).toBe(1)
    expect(freeQty(item, list, '2026-12-09', '2026-12-13', today).free).toBe(0)
    expect(freeQty(item, list, '2026-12-14', '2026-12-15', today).free).toBe(2)
    expect(freeQty(item, list, '2026-12-12', '2026-12-13', today, 'b').free).toBe(2)
    expect(freeQty(item, [booking({ status: 'returned' })], '2026-12-10', '2026-12-11', today).free).toBe(2)
  })
  it('sprzęt po terminie zwrotu nadal jest zajęty dziś', () => {
    const late = booking({ status: 'out', issued_on: '2026-11-20', date_from: '2026-11-20', date_to: '2026-11-25' })
    expect(freeQty({ id: 'z', qty: 1 }, [late], today, today, today).free).toBe(0)
    expect(lateDays({ ...late, returned_on: null }, today)).toBe(6)
    expect(lateDays({ status: 'returned', date_to: '2026-12-05', returned_on: '2026-12-04' }, today)).toBe(0)
  })
  it('ekran należy do modułu', () => expect(moduleForPath('/wypozyczalnia/x')).toBe('equipment_rental'))
})
