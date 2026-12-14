import { describe, it, expect } from 'vitest'
import { settleTrip, calendarDays, addWorkdays } from '@/lib/hr/trips/core'
import { guessKind, itemTotals } from '@/lib/hr/trips/docs-core'

describe('відрядження – розрахунок (UA)', () => {
  it('календарні дні включно з днями вибуття і прибуття', () => {
    expect(calendarDays('2026-12-01T20:00', '2026-12-03T08:00')).toBe(3)
    expect(calendarDays('2026-12-01T08:00', '2026-12-01T18:00')).toBe(1)
  })
  it('по Україні: 864,70 грн за день, аванс → повернення залишку', () => {
    const r = settleTrip({ start: '2026-12-01T06:00', end: '2026-12-02T20:00', country: 'UA', advanceUah: 3000 })
    expect(r.diet).toBe(1729.4)
    expect(r.taxableExcess).toBe(0)
    expect(r.toPay).toBe(-1270.6)
  })
  it('за кордоном: день прибуття за нормою України, понад 80 EUR – оподатковуваний надлишок', () => {
    const r = settleTrip({
      start: '2026-12-01T06:00',
      end: '2026-12-03T20:00',
      country: 'PL',
      dailyEur: 100,
      rate: 45,
      docs: itemTotals([
        { kind: 'ticket', paid_by: 'company', amount_base: 2000, nights: null },
        { kind: 'hotel', paid_by: 'employee', amount_base: 5000, nights: 2 },
      ]),
    })
    // 2 дні × 100 EUR × 45 = 9000 + 1 день × 864,70
    expect(r.foreignDays).toBe(2)
    expect(r.diet).toBe(9864.7)
    expect(r.taxableExcess).toBe(1800)
    expect(r.total).toBe(14864.7)
    expect(r.tripCost).toBe(16864.7)
  })
  it('строк звіту: 5 робочих днів після прибуття', () => {
    expect(addWorkdays('2026-12-04', 5)).toBe('2026-12-11')
  })
  it('розпізнає квитки і готелі', () => {
    expect(guessKind('АТ «Укрзалізниця»')).toBe('ticket')
    expect(guessKind('Готель Дністер')).toBe('hotel')
  })
})
