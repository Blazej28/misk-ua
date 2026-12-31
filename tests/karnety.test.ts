import { describe, expect, it } from 'vitest'
import {
  daysLeft,
  entriesLeft,
  entryProblem,
  passStatus,
  summary,
  usedEntries,
  validTo,
  type PassUse,
} from '@/lib/service-passes/core'
import { moduleForPath } from '@/lib/modules'

const use = (on: string, qty = 1): PassUse => ({ id: on, on, qty, note: null })
const pass = (x = {}) => ({
  entries: 3 as number | null,
  uses: [] as PassUse[],
  valid_from: '2026-12-01',
  valid_to: '2026-12-30' as string | null,
  cancelled: false,
  ...x,
})

describe('karnety', () => {
  it('ważność: pierwszy dzień się liczy, brak dni = bezterminowo', () => {
    expect(validTo('2026-12-01', 30)).toBe('2026-12-30')
    expect(validTo('2026-12-01', 1)).toBe('2026-12-01')
    expect(validTo('2026-12-01', null)).toBeNull()
  })
  it('licznik wejść i status', () => {
    const p = pass({ uses: [use('2026-12-02', 2)] })
    expect([usedEntries(p), entriesLeft(p)]).toEqual([2, 1])
    expect(entriesLeft(pass({ entries: null }))).toBeNull()
    expect(passStatus(p, '2026-12-30')).toBe('active')
    expect(passStatus(p, '2026-12-31')).toBe('expired')
    expect(passStatus(p, '2026-11-30')).toBe('future')
    expect(passStatus(pass({ uses: [use('2026-12-02', 3)] }), '2026-12-31')).toBe('used')
    expect(passStatus(pass({ cancelled: true }), '2026-12-02')).toBe('cancelled')
  })
  it('wejście: nie przed, nie po terminie i nie ponad limit', () => {
    const p = pass({ uses: [use('2026-12-02', 2)] })
    expect(entryProblem(p, '2026-12-30', 1)).toBeNull()
    expect(entryProblem(p, '2026-11-30', 1)).toContain('01.12.2026')
    expect(entryProblem(p, '2026-12-31', 1)).toContain('30.12.2026')
    expect(entryProblem(p, '2026-12-05', 2)).toContain('zostało tylko: 1')
    expect(entryProblem(pass({ uses: [use('2026-12-02', 3)] }), '2026-12-05', 1)).toContain('wykorzystane')
    expect(entryProblem(pass({ entries: null, valid_to: null }), '2030-01-01', 50)).toBeNull()
  })
  it('dni do końca i podsumowanie miesiąca', () => {
    expect(daysLeft(pass(), '2026-12-23')).toBe(7)
    expect(daysLeft(pass({ valid_to: null }), '2026-12-23')).toBeNull()
    const sold = (x = {}) => ({ ...pass(), price: 100, paid_on: null as string | null, sold_on: '2026-12-01', ...x })
    expect(
      summary(
        [sold(), sold({ paid_on: '2026-12-01' }), sold({ sold_on: '2026-11-30' }), sold({ cancelled: true })],
        '2026-12-23',
      ),
    ).toEqual({ active: 3, sold: 2, soldValue: 200, unpaid: 200 })
  })
  it('ekran należy do modułu', () => expect(moduleForPath('/karnety')).toBe('passes'))
})
