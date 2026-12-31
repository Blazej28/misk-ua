import { describe, expect, it } from 'vitest'
import { summarizeReceivables } from '@/lib/client/receivables'

const today = '2026-12-17'

describe('Klienci zalegają – podsumowanie niezapłaconej sprzedaży', () => {
  it('liczy pozostałą kwotę, po terminie i najbliższy termin', () => {
    const s = summarizeReceivables(
      [
        { id: 'a', kind: 'VAT', status: 'issued', gross_total: 1230, paid_amount: 230, due_date: '2026-12-01' },
        { id: 'b', kind: 'VAT', status: 'issued', gross_total: 500, paid_amount: 0, due_date: '2026-12-30' },
        { id: 'c', kind: 'VAT', status: 'issued', gross_total: 100, due_date: null, source: 'ksef' },
      ],
      today,
    )
    expect(s.count).toBe(3)
    expect(s.total).toBe(1600)
    expect(s.overdueCount).toBe(1)
    expect(s.overdueTotal).toBe(1000)
    expect(s.nextDue).toBe('2026-12-30')
    expect(s.items.map(i => i.id)).toEqual(['a', 'b', 'c'])
  })

  it('pomija proformy, szkice, zapłacone, korekty na minus i w pełni zapłacone', () => {
    const s = summarizeReceivables(
      [
        { id: 'p', kind: 'PRO', status: 'issued', gross_total: 100 },
        { id: 'd', kind: 'VAT', status: 'draft', gross_total: 100 },
        { id: 'z', kind: 'VAT', status: 'issued', gross_total: 100, payment_status: 'paid' },
        { id: 'k', kind: 'KOR', status: 'issued', gross_total: -50 },
        { id: 'f', kind: 'VAT', status: 'issued', gross_total: 100, paid_amount: 100, payment_status: 'partial' },
      ],
      today,
    )
    expect(s.count).toBe(0)
    expect(s.total).toBe(0)
  })

  it('waluta: przelicza kursem z gross_pln, bez kursu nie wlicza do sumy', () => {
    const s = summarizeReceivables(
      [
        { id: 'e', status: 'issued', currency: 'EUR', gross_total: 100, gross_pln: 425 },
        { id: 'x', status: 'issued', currency: 'EUR', gross_total: 100, gross_pln: null },
      ],
      today,
    )
    expect(s.total).toBe(425)
    expect(s.withoutRate).toBe(1)
  })
})
