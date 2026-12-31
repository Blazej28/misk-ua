import { describe, expect, it } from 'vitest'
import { calibrationReport, matchesExpected, REGRESSION_EVALUATORS, runRegression } from '@/lib/decisions/regression'

describe('testy regresji na przypadkach wzorcowych', () => {
  it('przykład z formularza przechodzi (wynik liczy ta sama funkcja co księgi)', () => {
    const e = REGRESSION_EVALUATORS['RYCZALT-PODZIAL']
    expect(e.run(e.example.input)).toMatchObject(e.example.expected as object)
  })

  it('zalicza, wykrywa błąd i pomija przypadki bez automatycznego sprawdzenia', () => {
    const e = REGRESSION_EVALUATORS['RYCZALT-PODZIAL']
    const r = runRegression([
      { id: '1', title: 'dobry', rule_code: 'RYCZALT-PODZIAL', input: e.example.input, expected: e.example.expected },
      { id: '2', title: 'zły', rule_code: 'RYCZALT-PODZIAL', input: e.example.input, expected: { proposals: 3 } },
      { id: '3', title: 'bez funkcji', rule_code: 'VAT-COS', input: {}, expected: {} },
    ])
    expect([r.cases, r.passed, r.failed, r.skipped]).toEqual([3, 1, 1, 1])
  })

  it('porównanie częściowe z dokładnością do grosza', () => {
    expect(matchesExpected({ a: 1.001, b: 2 }, { a: 1 })).toBe(true)
    expect(matchesExpected({ a: 1.01 }, { a: 1 })).toBe(false)
    expect(matchesExpected([1, 2], [1])).toBe(false)
  })
})

describe('kalibracja na niezależnym zbiorze', () => {
  it('bez ECE poniżej 30 przypadków; od 30 liczy różnicę deklarowanej pewności i potwierdzeń', () => {
    const few = calibrationReport([{ confidence: 0.9, label: 'wysoki', confirmed: true }])
    expect(few.ece).toBeNull()
    const rows = Array.from({ length: 40 }, (_, i) => ({ confidence: 0.9, label: 'wysoki', confirmed: i < 36 }))
    const r = calibrationReport(rows)
    expect(r.n).toBe(40)
    expect(r.ece).toBeCloseTo(0, 2)
    const over = calibrationReport(rows.map((x, i) => ({ ...x, confirmed: i < 20 })))
    expect(over.ece).toBeCloseTo(0.4, 2)
    expect(over.byLabel[0]).toEqual({ label: 'wysoki', n: 40, confirmed: 20 })
  })
})
