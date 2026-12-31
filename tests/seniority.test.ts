import { describe, expect, it } from 'vitest'
import { mergePeriods, seniorityDays, senioritySummary, toYmd, ymdLabel } from '@/lib/hr/seniority'

describe('staż pracy 2026', () => {
  it('nakładające się okresy liczy raz', () => {
    const p = [
      { from: '2020-01-01', to: '2020-12-31', kind: 'mandate' },
      { from: '2020-06-01', to: '2021-03-31', kind: 'business' },
    ]
    expect(mergePeriods(p, '2026-12-04')).toEqual([{ from: '2020-01-01', to: '2021-03-31' }])
    expect(seniorityDays(p, '2026-12-04')).toBe(456)
  })
  it('stykające się okresy łączy, okres bez końca trwa do dziś', () => {
    expect(
      mergePeriods(
        [
          { from: '2026-01-01', to: '2026-01-31' },
          { from: '2026-02-01', to: null },
        ],
        '2026-02-10',
      ),
    ).toEqual([{ from: '2026-01-01', to: '2026-02-10' }])
  })
  it('przelicza dni na lata, miesiące, dni', () => {
    expect(toYmd(400)).toEqual({ years: 1, months: 1, days: 10 })
    expect(ymdLabel({ years: 3, months: 2, days: 1 })).toBe('3 lata, 2 miesiące, 1 dzień')
    expect(ymdLabel({ years: 12, months: 5, days: 0 })).toBe('12 lat, 5 miesięcy, 0 dni')
  })
  it('pokazuje, ile dodały nowe przepisy', () => {
    const s = senioritySummary({
      periods: [{ from: '2024-01-01', to: '2024-12-31', kind: 'business' }],
      hireDate: '2025-01-01',
      today: '2025-12-31',
    })
    expect(s.totalDays).toBe(731)
    expect(s.employmentDays).toBe(365)
    expect(s.addedByNewRules).toBe(366)
    expect(s.byKind.business).toBe(366)
  })
})
