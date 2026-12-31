import { describe, it, expect } from 'vitest'
import { vacationBalance } from '@/lib/hr/vacation'

const base = { fte: 1, priorPeriods: [], vacations: [], endDate: null, today: '2026-06-15' }

describe('wymiar urlopu', () => {
  it('wyższe (8 lat) + 2 lata pracy = 26 dni', () => {
    const r = vacationBalance({ ...base, year: 2026, hireDate: '2024-01-01', education: 'higher' })
    expect(r.base).toBe(26)
    expect(r.entitlement).toBe(26)
  })
  it('średnie ogólne (4 lata) + 3 lata = 20 dni', () => {
    const r = vacationBalance({ ...base, year: 2026, hireDate: '2023-01-01', education: 'secondary_general' })
    expect(r.entitlement).toBe(20)
  })
  it('zatrudnienie od 15 marca: 10/12 z 20 = 17 dni (w górę)', () => {
    const r = vacationBalance({ ...base, year: 2026, hireDate: '2026-03-15', education: null })
    expect(r.entitlement).toBe(17)
  })
  it('pół etatu: 26 × 0,5 = 13', () => {
    const r = vacationBalance({ ...base, fte: 0.5, year: 2026, hireDate: '2010-01-01', education: null })
    expect(r.entitlement).toBe(13)
  })
  it('poprzednia praca z historii ubezpieczeń liczy się do stażu', () => {
    const r = vacationBalance({
      ...base,
      year: 2026,
      hireDate: '2025-01-01',
      education: 'secondary_general',
      priorPeriods: [{ from: '2015-01-01', to: '2020-12-31' }],
    })
    expect(r.base).toBe(26)
  })
  it('urlop zaległy, wykorzystany i zaplanowany', () => {
    const r = vacationBalance({
      ...base,
      year: 2026,
      hireDate: '2022-01-01',
      education: 'secondary_general',
      vacations: [
        { from: '2025-06-02', to: '2025-06-13' }, // 10 dni w 2025 → zaległe 10
        { from: '2026-05-04', to: '2026-05-08' }, // 5 dni wykorzystane
        { from: '2026-08-03', to: '2026-08-07' }, // 5 dni zaplanowane
      ],
    })
    expect(r.carryOver).toBe(10)
    expect(r.used).toBe(5)
    expect(r.planned).toBe(5)
    expect(r.remaining).toBe(20)
  })
})
