import { describe, expect, it } from 'vitest'
import { pickUnbookedForMonth } from '@/lib/jpk/reconcile'

describe('Porównanie z JPK – niezaksięgowane zakupy miesiąca', () => {
  const rows = [
    { id: 'a', issue_date: '2026-10-05', acquisition_date: '2026-10-06', review_status: 'new' },
    { id: 'b', issue_date: '2026-09-30', acquisition_date: '2026-10-02', review_status: 'new' },
    { id: 'c', issue_date: '2026-10-20', acquisition_date: '2026-10-20', review_status: 'rejected' },
    { id: 'd', issue_date: '2026-10-31', acquisition_date: '2026-11-03', review_status: 'hidden' },
    { id: 'e', issue_date: '2026-10-31', acquisition_date: '2026-11-03', review_status: 'accepted' },
  ]
  it('wg daty wystawienia (domyślnie)', () => {
    expect(pickUnbookedForMonth(rows, null, 2026, 10).map(r => r.id)).toEqual(['a', 'e'])
  })
  it('wg daty otrzymania', () => {
    expect(pickUnbookedForMonth(rows, 'receipt', 2026, 10).map(r => r.id)).toEqual(['a', 'b'])
  })
  it('pomija odrzucone i ukryte', () => {
    expect(pickUnbookedForMonth(rows, null, 2026, 10).some(r => r.id === 'c' || r.id === 'd')).toBe(false)
  })
})
