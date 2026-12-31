import { describe, expect, it } from 'vitest'
import { compareTaxForms } from '@/lib/tax-form-compare'
import {
  MIN_SAVINGS,
  buildReview,
  formMatchesRecommendation,
  inheritStatus,
  resolveOnFormChange,
  reviewStats,
  reviewSummary,
} from '@/lib/tax-form-review/core'

const jdg = (revenue: number, costs: number) =>
  compareTaxForms({
    year: 2026,
    legalForm: 'jdg',
    revenue,
    costs,
    social: 20_000,
    ryczaltRate: 12,
    ipBoxShare: 0,
    eurRate: 4.25,
  })

describe('przegląd formy opodatkowania – rekomendacja', () => {
  it('JDG na skali z wysokim dochodem: MiSKa proponuje zmianę i liczy oszczędność', () => {
    const result = jdg(600_000, 50_000)
    const d = buildReview({ result, currentForm: 'skala', currentRyczaltRate: null, monthsWithData: 12 })
    expect(d.verdict).toBe('zmiana')
    expect(d.recommended_form).not.toBe('skala')
    expect(d.savings).toBeGreaterThanOrEqual(MIN_SAVINGS)
    expect(d.savings).toBe((d.current_total ?? 0) - (d.best_total ?? 0))
    expect(reviewSummary(d)).toContain('MiSKa proponuje')
  })

  it('obecna forma jest najtańsza → bez zmian', () => {
    const result = jdg(600_000, 50_000)
    const best = result.best as 'skala' | 'liniowy' | 'ryczalt'
    const d = buildReview({ result, currentForm: best, currentRyczaltRate: null, monthsWithData: 12 })
    expect(d.verdict).toBe('bez_zmian')
    expect(d.savings).toBe(0)
    expect(d.recommended_form).toBe(best)
  })

  it('brak przychodu → za mało danych; brak formy → brak_formy', () => {
    expect(
      buildReview({ result: jdg(0, 0), currentForm: 'skala', currentRyczaltRate: null, monthsWithData: 0 }).verdict,
    ).toBe('brak_danych')
    expect(
      buildReview({ result: jdg(200_000, 20_000), currentForm: 'not_set', currentRyczaltRate: null, monthsWithData: 6 })
        .verdict,
    ).toBe('brak_formy')
  })
})

describe('przegląd formy opodatkowania – wynik po zmianie formy przez klienta', () => {
  const open = [
    {
      id: 'a',
      current_form: 'skala',
      recommended_form: 'ryczalt',
      verdict: 'zmiana' as const,
      status: 'przekazana' as const,
    },
    {
      id: 'b',
      current_form: 'skala',
      recommended_form: 'skala',
      verdict: 'bez_zmian' as const,
      status: 'nowa' as const,
    },
    {
      id: 'c',
      current_form: 'skala',
      recommended_form: 'ryczalt',
      verdict: 'zmiana' as const,
      status: 'nieaktualna' as const,
    },
  ]
  it('zmiana na formę z rekomendacji = zgodnie z MiSKą; nieaktualne pomijane', () => {
    const r = resolveOnFormChange(open, 'ryczalt')
    expect(r.map(x => [x.id, x.outcome])).toEqual([
      ['a', 'zgodnie'],
      ['b', 'inaczej'],
    ])
  })
  it('inna forma = inaczej; ta sama forma co przy sprawdzeniu = nic', () => {
    expect(resolveOnFormChange(open, 'liniowy').find(x => x.id === 'a')?.outcome).toBe('inaczej')
    expect(resolveOnFormChange(open, 'skala')).toEqual([])
    expect(resolveOnFormChange(open, 'not_set')).toEqual([])
  })
  it('IP Box liczy się przy przejściu na liniowy', () => {
    expect(formMatchesRecommendation('ip_box', 'liniowy')).toBe(true)
    expect(formMatchesRecommendation('ip_box', 'ryczalt')).toBe(false)
  })
  it('nowe sprawdzenie z tą samą propozycją przejmuje status księgowej', () => {
    const prev = [{ recommended_form: 'ryczalt', status: 'przekazana' as const, status_note: 'rozmowa 10.12' }]
    expect(inheritStatus(prev, { recommended_form: 'ryczalt', verdict: 'zmiana' })).toEqual({
      status: 'przekazana',
      status_note: 'rozmowa 10.12',
    })
    expect(inheritStatus(prev, { recommended_form: 'liniowy', verdict: 'zmiana' }).status).toBe('nowa')
  })
  it('skuteczność MiSKi', () => {
    const s = reviewStats([
      { verdict: 'zmiana', status: 'zmieniona', outcome: 'zgodnie', savings: 5000 },
      { verdict: 'zmiana', status: 'zmieniona', outcome: 'inaczej', savings: 2000 },
      { verdict: 'zmiana', status: 'nowa', outcome: null, savings: 3000 },
      { verdict: 'zmiana', status: 'nieaktualna', outcome: null, savings: 9000 },
      { verdict: 'bez_zmian', status: 'nowa', outcome: null, savings: 0 },
    ])
    expect(s).toEqual({ recommended: 3, waiting: 1, hits: 1, other: 1, hitSavings: 5000, waitingSavings: 3000 })
  })
})
