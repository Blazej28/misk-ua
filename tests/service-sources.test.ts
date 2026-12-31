import { describe, expect, it } from 'vitest'
import { emptyCounts } from '@/lib/office/counters-core'
import { billingMonths, hours, lineQuantity, measuredFrom } from '@/lib/invoicing/service-sources'

describe('faktura biura – pozycje zmienne', () => {
  it('liczy miesiące rozliczenia przed miesiącem wystawienia', () => {
    expect(billingMonths('2027-01-01', 'monthly')).toEqual(['2026-12'])
    expect(billingMonths('2026-04-05', 'quarterly')).toEqual(['2026-01', '2026-02', '2026-03'])
  })

  it.each([
    ['yearly', 2, 24, '2025-01'],
    ['yearly', 3, 36, '2024-01'],
    ['yearly', 12, 144, '2015-01'],
    ['quarterly', 12, 36, '2024-01'],
    ['monthly', 12, 12, '2026-01'],
  ])('okres %s × %i to wszystkie miesiące do poprzedniego, bez luk', (frequency, interval, n, first) => {
    const months = billingMonths('2027-01-01', frequency, interval)
    expect(months).toHaveLength(n)
    expect(months[0]).toBe(first)
    expect(months.at(-1)).toBe('2026-12')
    expect(new Set(months).size).toBe(n)
  })

  it('zaokrągla czas w górę do kwadransa', () => {
    expect(hours(0)).toBe(0)
    expect(hours(50)).toBe(1)
    expect(hours(61)).toBe(1.25)
  })

  it('fakturuje nadwyżkę ponad abonament, stała pozycja bez zmian', () => {
    const c = emptyCounts()
    c.sales = 20
    c.purchases = 25
    c.employees = 3
    const m = measuredFrom(c, 95, 60)
    expect(m.documents).toBe(45)
    expect(lineQuantity({ source: 'documents', quantity: 1, included: 30 }, m)).toBe(15)
    expect(lineQuantity({ source: 'documents', quantity: 1, included: 50 }, m)).toBe(0)
    expect(lineQuantity({ source: 'employees', quantity: 1, included: 0 }, m)).toBe(3)
    expect(lineQuantity({ source: 'extra_time', quantity: 1 }, m)).toBe(1.75)
    expect(lineQuantity({ source: 'meetings', quantity: 1 }, m)).toBe(1)
    expect(lineQuantity({ source: 'fixed', quantity: 2 }, m)).toBe(2)
  })
})
