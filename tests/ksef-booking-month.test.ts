import { describe, it, expect } from 'vitest'
import { bookingDateForMonth, defaultBookingDate, isMonth } from '@/lib/ksef/booking-month'

describe('miesiąc księgowy zakupów', () => {
  it('reguła domyślna to data wystawienia', () => {
    expect(defaultBookingDate(null, '2026-10-30', '2026-11-02T08:00:00Z')).toBe('2026-10-30')
    expect(defaultBookingDate('issue', '2026-10-30', '2026-11-02T08:00:00Z')).toBe('2026-10-30')
  })
  it('reguła „otrzymanie” bierze datę z KSeF, a bez niej datę wystawienia', () => {
    expect(defaultBookingDate('receipt', '2026-10-30', '2026-11-02T08:00:00Z')).toBe('2026-11-02')
    expect(defaultBookingDate('receipt', '2026-10-30', null)).toBe('2026-10-30')
  })
  it('przeniesienie do miesiąca', () => {
    expect(bookingDateForMonth('2026-11', '2026-10-30', '2026-11-02')).toBe('2026-11-02')
    expect(bookingDateForMonth('2026-10', '2026-10-30', '2026-11-02')).toBe('2026-10-30')
    expect(bookingDateForMonth('2026-12', '2026-10-30', null)).toBe('2026-12-01')
    expect(bookingDateForMonth('2026-02', '2026-10-30', null)).toBe('2026-02-28')
  })
  it('walidacja miesiąca', () => {
    expect(isMonth('2026-11')).toBe(true)
    expect(isMonth('2026-13')).toBe(false)
  })
})
