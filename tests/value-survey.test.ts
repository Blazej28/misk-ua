import { describe, expect, it } from 'vitest'
import {
  SURVEY_THRESHOLD_SECONDS,
  buildSurveyStats,
  clampPingSeconds,
  isSurveyDue,
  median,
  moduleForPath,
  normalizeGroups,
  parseSurveyAnswers,
  proposalsOf,
  snoozedNextShow,
  surveyMode,
  usedModules,
  type SurveyRow,
} from '@/lib/value-survey/core'
import { SURVEY_TEXTS } from '@/lib/value-survey/texts'

describe('MISK-006 ankieta wartości', () => {
  it('mierzy tylko demo i tryb testowy, nigdy superadmina ani „Widok jako”', () => {
    expect(surveyMode({ demoSession: false, testMode: false, superAdmin: false, preview: false })).toBeNull()
    expect(surveyMode({ demoSession: true, testMode: false, superAdmin: false, preview: false })).toBe('demo')
    expect(surveyMode({ demoSession: false, testMode: true, superAdmin: false, preview: false })).toBe('test')
    expect(surveyMode({ demoSession: true, testMode: true, superAdmin: true, preview: false })).toBeNull()
    expect(surveyMode({ demoSession: true, testMode: false, superAdmin: false, preview: true })).toBeNull()
  })

  it('pokazuje ankietę po 5 h i nigdy po wypełnieniu', () => {
    expect(
      isSurveyDue({
        active_seconds: SURVEY_THRESHOLD_SECONDS - 1,
        next_show_seconds: SURVEY_THRESHOLD_SECONDS,
        completed_at: null,
      }),
    ).toBe(false)
    expect(
      isSurveyDue({
        active_seconds: SURVEY_THRESHOLD_SECONDS,
        next_show_seconds: SURVEY_THRESHOLD_SECONDS,
        completed_at: null,
      }),
    ).toBe(true)
    expect(isSurveyDue({ active_seconds: 99_999, next_show_seconds: 0, completed_at: '2026-12-07T10:00:00Z' })).toBe(
      false,
    )
    const next = snoozedNextShow(SURVEY_THRESHOLD_SECONDS + 10)
    expect(
      isSurveyDue({ active_seconds: SURVEY_THRESHOLD_SECONDS + 100, next_show_seconds: next, completed_at: null }),
    ).toBe(false)
    expect(isSurveyDue({ active_seconds: next, next_show_seconds: next, completed_at: null })).toBe(true)
  })

  it('nie przyjmuje więcej sekund, niż minęło od poprzedniego zgłoszenia', () => {
    const now = Date.parse('2026-12-07T10:00:00Z')
    expect(clampPingSeconds(60, null, now)).toBe(60)
    expect(clampPingSeconds(5000, null, now)).toBe(90)
    expect(clampPingSeconds(-5, null, now)).toBe(0)
    expect(clampPingSeconds(60, '2026-12-07T09:59:50Z', now)).toBe(25)
  })

  it('przypisuje panele do modułów (najdłuższy prefiks)', () => {
    expect(moduleForPath('/invoices/bank')).toBe('bank')
    expect(moduleForPath('/invoices/sales/123')).toBe('invoices')
    expect(moduleForPath('/hr/payroll')).toBe('hr')
    expect(moduleForPath('/nieznany')).toBeNull()
    expect(
      usedModules([
        { path: '/hr', seconds: 10 },
        { path: '/invoices/bank', seconds: 50 },
        { path: '/si-msk', seconds: 0 },
      ]),
    ).toEqual(['bank', 'hr'])
  })

  it('sprawdza odpowiedzi i nie wymyśla kwot', () => {
    expect(parseSurveyAnswers({}).ok).toBe(false)
    const r = parseSurveyAnswers({
      overall_score: 8,
      module_scores: { invoices: 5, hacker: 3, bank: 9 },
      valuable_features: ['accountant_chat', 'x', 'accountant_chat'],
      price_app: '99,50',
      price_with_accounting: '',
      industry_key: 'it',
      missing: '  ',
    })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.answers.module_scores).toEqual({ invoices: 5 })
    expect(r.answers.valuable_features).toEqual(['accountant_chat'])
    expect(r.answers.price_app).toBe(99.5)
    expect(r.answers.price_with_accounting).toBeNull()
    expect(r.answers.missing).toBeNull()
    expect(r.answers.industry_key).toBe('it')
  })

  it('liczy średnią i medianę cen, wyniki wg branż, tylko w walucie wersji', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    const base: SurveyRow = {
      user_id: 'u1',
      mode: 'demo',
      active_seconds: 18000,
      first_shown_at: 'x',
      dismiss_count: 0,
      completed_at: '2026-12-07',
      overall_score: 8,
      module_scores: { invoices: 4 },
      valuable_features: ['invoicing'],
      valuable_other: null,
      price_app: '100',
      price_with_accounting: 300,
      currency: SURVEY_TEXTS.currency,
      missing: 'eksport',
      dream_feature: null,
      industry_key: 'it',
    }
    const rows: SurveyRow[] = [
      base,
      { ...base, user_id: 'u2', overall_score: 6, price_app: 200, price_with_accounting: null, industry_key: null },
      { ...base, user_id: 'u3', price_app: 50, currency: 'XXX' },
      { ...base, user_id: 'u4', completed_at: null, first_shown_at: null },
    ]
    const s = buildSurveyStats(rows, SURVEY_TEXTS.currency)
    expect(s.completed).toBe(2)
    expect(s.price_app).toMatchObject({ answers: 2, mean: 150, median: 150, min: 100, max: 200 })
    expect(s.price_with_accounting.answers).toBe(1)
    expect(s.score.mean).toBe(7)
    expect(s.industries.map(i => i.key).sort()).toEqual(['it', 'unknown'])
    expect(s.features[0]).toMatchObject({ key: 'invoicing', count: 2 })
  })

  it('grupy AI: tylko istniejące propozycje, reszta w „Pozostałe”, ranking wg liczby osób', () => {
    const rows = [
      { user_id: 'a', completed_at: 'x', missing: 'eksport do Excela', dream_feature: 'aplikacja na telefon' },
      { user_id: 'b', completed_at: 'x', missing: 'excel', dream_feature: null },
      { user_id: 'c', completed_at: 'x', missing: 'coś', dream_feature: null },
    ] as unknown as SurveyRow[]
    const props = proposalsOf(rows)
    expect(props).toHaveLength(4)
    const g = normalizeGroups(
      [
        { label: 'Telefon', ids: ['a:d', 'nie-ma'] },
        { label: 'Eksport', summary: 's', ids: ['a:m', 'b:m', 'a:d'] },
      ],
      props,
      'Pozostałe',
    )
    expect(g.map(x => [x.label, x.users])).toEqual([
      ['Eksport', 2],
      ['Telefon', 1],
      ['Pozostałe', 1],
    ])
  })

  it('teksty nie podpowiadają kwot', () => {
    const all = JSON.stringify(SURVEY_TEXTS.questions)
    expect(all).not.toMatch(/\d+\s*(zł|PLN|€|EUR|грн|UAH)/)
  })
})
