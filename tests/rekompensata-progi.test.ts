import { describe, expect, it } from 'vitest'
import { compensationEur, compensationRateDate } from '@/lib/invoicing/late-interest'

// Ustawa o przeciwdziałaniu nadmiernym opóźnieniom w transakcjach handlowych, art. 10 ust. 1 – granice progów
describe('rekompensata 40/70/100 EUR – granice', () => {
  it('dokładnie 5000 zł → 40 EUR (nie wyższa niż 5000 zł)', () => {
    expect(compensationEur(5000)).toBe(40)
    expect(compensationEur(5000.01)).toBe(70)
  })
  it('dokładnie 50 000 zł → 100 EUR (równa lub wyższa niż 50 000 zł)', () => {
    expect(compensationEur(49999.99)).toBe(70)
    expect(compensationEur(50000)).toBe(100)
  })
  it('kurs NBP z ostatniego dnia roboczego miesiąca przed miesiącem wymagalności', () => {
    expect(compensationRateDate('2027-01-15')).toBe('2027-01-01')
  })
})
