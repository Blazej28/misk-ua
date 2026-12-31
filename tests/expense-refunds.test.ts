import { describe, expect, it } from 'vitest'
import { PERSON_KEY_RE, lastMonths, payeeKeyOf, refundTitle } from '@/lib/invoicing/refunds-core'
import { split35 } from '@/lib/bank/elixir'

describe('zwroty pracownikom', () => {
  it('domyślnie zwrot dla osoby, która przesłała dokument', () => {
    expect(payeeKeyOf({ refund_to: null, submitted_by: 'user-11' })).toBe('u:user-11')
    expect(payeeKeyOf({ refund_to: 'e:7b1c', submitted_by: 'user-11' })).toBe('e:7b1c')
    expect(payeeKeyOf({ refund_to: null, submitted_by: null })).toBeNull()
  })

  it('klucz osoby', () => {
    expect(PERSON_KEY_RE.test('u:user-11')).toBe(true)
    expect(PERSON_KEY_RE.test('e:3f2a6c1e-0000-4000-8000-000000000000')).toBe(true)
    expect(PERSON_KEY_RE.test('x:1')).toBe(false)
    expect(PERSON_KEY_RE.test("u:1'; drop")).toBe(false)
  })

  it('tytuł przelewu z numerami dokumentów i miesiącem', () => {
    const t = refundTitle(
      [
        { invoice_number: 'FV 1/11', issue_date: '2026-11-03' },
        { invoice_number: 'PAR 7', issue_date: '2026-11-20' },
      ],
      '2026-11',
    )
    expect(t).toBe('Zwrot wydatkow 11.2026: FV 1/11, PAR 7')
    const many = refundTitle(Array.from({ length: 30 }, (_, i) => ({ invoice_number: `F/${i}`, issue_date: null })))
    expect(many.startsWith('Zwrot wydatkow - 30 dokumentow')).toBe(true)
    expect(
      split35(many)
        .split('|')
        .every(l => l.length <= 35),
    ).toBe(true)
  })

  it('ostatnie miesiące', () => {
    expect(lastMonths(3, new Date(2026, 0, 15))).toEqual(['2026-01', '2025-12', '2025-11'])
  })
})
