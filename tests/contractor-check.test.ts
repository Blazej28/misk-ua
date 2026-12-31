import { describe, expect, it } from 'vitest'
import { overall, paymentFinding, paymentHistory, reportText, type PayRow } from '@/lib/si-msk/contractor-check-core'

const row = (p: Partial<PayRow>): PayRow => ({
  gross: 100,
  paid: 0,
  currency: 'X',
  status: 'issued',
  payment: 'unpaid',
  due: '2026-11-01',
  paidAt: null,
  ...p,
})

describe('MiSKa: sprawdzenie kontrahenta (część wspólna)', () => {
  it('liczy zaległości i spóźnienia', () => {
    const h = paymentHistory(
      [
        row({ payment: 'paid', paid: 100, due: '2026-10-01', paidAt: '2026-10-11' }),
        row({ payment: 'paid', paid: 100, due: '2026-10-01', paidAt: '2026-09-30' }),
        row({ due: '2026-11-01' }),
        row({ due: '2026-12-20' }),
        row({ status: 'draft' }),
      ],
      '2026-12-11',
    )
    expect(h).toMatchObject({ invoices: 4, paid: 2, paidLate: 1, avgLateDays: 5, overdue: 1, oldestOverdueDays: 40 })
    expect(h.overdueAmount).toEqual({ X: 100 })
    expect(paymentFinding(h, { url: '/k' }).level).toBe('risk')
  })
  it('bez faktur – informacja, a nie ocena', () => {
    const f = paymentFinding(paymentHistory([], '2026-12-11'), { url: '/k' })
    expect(f.level).toBe('info')
    expect(overall([f, { source: 'R', url: 'u', level: 'manual', text: 't' }])).toBe('brak danych')
  })
  it('raport: ocena z najgorszego automatycznego wyniku, linki ręczne osobno', () => {
    const t = reportText({
      name: 'Firma',
      idLabel: 'NIP',
      id: '1',
      checkedAt: 'dziś',
      findings: [
        { source: 'A', url: 'https://a', level: 'ok', text: 'ok' },
        { source: 'B', url: 'https://b', level: 'warn', text: 'uwaga' },
        { source: 'KRD', url: 'https://krd', level: 'manual', text: 'płatne' },
      ],
    })
    expect(t).toContain('OCENA: UWAGA')
    expect(t).toContain('Nie sprawdzone automatycznie')
    expect(t).toContain('https://krd')
  })
})
