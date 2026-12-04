import { describe, it, expect } from 'vitest'
import { settleTrip } from '@/lib/hr/trips/core'

describe('delegacje – rozliczenie', () => {
  it('krajowa do doby: <8 h bez diety, 8–12 h pół, >12 h cała', () => {
    expect(settleTrip({ start: '2026-12-01T08:00', end: '2026-12-01T15:30', country: 'PL' }).diet).toBe(0)
    expect(settleTrip({ start: '2026-12-01T08:00', end: '2026-12-01T18:00', country: 'PL' }).diet).toBe(22.5)
    expect(settleTrip({ start: '2026-12-01T06:00', end: '2026-12-01T19:00', country: 'PL' }).diet).toBe(45)
  })
  it('krajowa ponad dobę: pełne doby + reszta (do 8 h pół, więcej cała), posiłki i ryczałty', () => {
    const r = settleTrip({
      start: '2026-12-01T06:00', end: '2026-12-03T10:00', country: 'PL',
      meals: { breakfast: 2, lunch: 1 }, lumpNights: 2, localTransport: true, advancePln: 100,
    })
    // 52 h = 2 doby + 4 h → 2,5 diety = 112,50; posiłki: 2×25% + 50% = 100% = 45 → 67,50
    expect(r.diets).toBe(2.5)
    expect(r.diet).toBe(67.5)
    expect(r.lumpNights).toBe(135)
    expect(r.localTransport).toBe(27) // 3 rozpoczęte doby × 9 zł
    expect(r.total).toBe(229.5)
    expect(r.toPay).toBe(129.5)
  })
  it('zagraniczna: 1/3 do 8 h, nocleg ryczałtem 25% limitu, przeliczenie kursem', () => {
    const r = settleTrip({ start: '2026-12-01T10:00', end: '2026-12-02T16:00', country: 'DE', lumpNights: 1, rate: 4.25 })
    // 30 h = 1 doba + 6 h → 1 1/3 diety × 49 = 65,33; nocleg 25% × 170 = 42,5
    expect(r.diet).toBe(65.33)
    expect(r.lumpNights).toBe(42.5)
    expect(r.foreignPln).toBe(Math.round((65.33 + 42.5) * 4.25 * 100) / 100)
  })
  it('kilometrówka i ostrzeżenie o limicie hotelu', () => {
    const r = settleTrip({ start: '2026-12-01T06:00', end: '2026-12-02T20:00', country: 'PL', mileage: [{ km: 200, rateClass: 'car_gt900' }], hotelAmount: 1000, hotelNights: 1 })
    expect(r.mileage).toBe(230)
    expect(r.warnings.join()).toContain('limit 900')
  })
})
