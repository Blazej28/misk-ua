import { describe, expect, it } from 'vitest'
import {
  activitySuggestions,
  autoAsEntries,
  autoTickMs,
  autoTrackedCompanies,
  canSeeOfficeProfit,
  clientProfitReport,
  formatMinutes,
  parseDuration,
  pricingStatus,
  sortProfit,
  staffMonthReport,
  timerMinutes,
} from '@/lib/office/time-core'

describe('czas pracy biura', () => {
  it('odczytuje czas wpisany ręcznie', () => {
    expect(parseDuration('45')).toBe(45)
    expect(parseDuration('1:30')).toBe(90)
    expect(parseDuration('1,5 h')).toBe(90)
    expect(parseDuration('2h')).toBe(120)
    expect(parseDuration('1h 15min')).toBe(75)
    expect(parseDuration('20 min')).toBe(20)
    expect(parseDuration(30)).toBe(30)
    expect(parseDuration('')).toBeNull()
    expect(parseDuration('0')).toBeNull()
    expect(parseDuration('25 h')).toBeNull()
    expect(parseDuration('abc')).toBeNull()
  })

  it('liczy minuty timera i formatuje czas', () => {
    expect(timerMinutes('2026-12-02T10:00:00Z', '2026-12-02T11:29:40Z')).toBe(90)
    expect(timerMinutes('2026-12-02T10:00:00Z', '2026-12-02T10:00:10Z')).toBe(1)
    expect(timerMinutes('2026-12-02T10:00:00Z', '2026-12-02T09:00:00Z')).toBe(0)
    expect(timerMinutes('2026-12-01T10:00:00Z', '2026-12-03T10:00:00Z')).toBe(1440)
    expect(formatMinutes(95)).toBe('1 h 35 min')
    expect(formatMinutes(60)).toBe('1 h')
    expect(formatMinutes(20)).toBe('20 min')
  })

  it('ocenia wycenę klienta', () => {
    expect(pricingStatus(null, 120, null, 100)).toBe('no_fee')
    expect(pricingStatus(500, 0, 500, 100)).toBe('no_time')
    expect(pricingStatus(500, 12 * 60, 0, 100)).toBe('bad') // 41,67 zł/h
    expect(pricingStatus(500, 4 * 60, -10, 100)).toBe('bad') // strata
    expect(pricingStatus(500, 4.5 * 60, 100, 100)).toBe('warn') // 111 zł/h
    expect(pricingStatus(500, 2 * 60, 300, 100)).toBe('ok') // 250 zł/h
  })

  it('raport rentowności: 2 h świetnie, 12 h koszmarnie', () => {
    const entries = [
      { user_id: 'ilona', company_id: 'a', work_date: '2026-11-03', minutes: 120 },
      { user_id: 'ilona', company_id: 'b', work_date: '2026-11-03', minutes: 600 },
      { user_id: 'ola', company_id: 'b', work_date: '2026-11-04', minutes: 120 },
      { user_id: 'ola', company_id: 'b', work_date: '2026-11-05', minutes: 300, running: true },
    ]
    const r = clientProfitReport(['a', 'b', 'c'], entries, { a: 500, b: 500 }, { ilona: 60, ola: 40 }, 100)
    const a = r.find(x => x.company_id === 'a')!
    const b = r.find(x => x.company_id === 'b')!
    const c = r.find(x => x.company_id === 'c')!
    expect(a).toMatchObject({
      minutes: 120,
      effective_rate: 250,
      labor_cost: 120,
      margin: 380,
      margin_pct: 76,
      status: 'ok',
    })
    expect(b).toMatchObject({
      minutes: 720,
      hours: 12,
      effective_rate: 41.67,
      labor_cost: 680,
      margin: -180,
      status: 'bad',
    })
    expect(b.by_user.map(u => u.user_id)).toEqual(['ilona', 'ola'])
    expect(c.status).toBe('no_fee')
    expect([...r].sort(sortProfit).map(x => x.company_id)).toEqual(['b', 'c', 'a'])
  })

  it('zaznacza czas bez kosztu godziny', () => {
    const r = clientProfitReport(
      ['a'],
      [{ user_id: 'x', company_id: 'a', work_date: '2026-11-01', minutes: 90 }],
      { a: 300 },
      {},
    )
    expect(r[0]).toMatchObject({ labor_cost: 0, minutes_without_rate: 90 })
  })

  it('rozlicza czas pracowników', () => {
    const s = staffMonthReport(
      ['ilona', 'ola', 'nowa'],
      [
        { user_id: 'ilona', company_id: 'a', work_date: '2026-11-03', minutes: 120 },
        { user_id: 'ilona', company_id: 'b', work_date: '2026-11-04', minutes: 60 },
        { user_id: 'ola', company_id: 'b', work_date: '2026-11-04', minutes: 30 },
      ],
      { ilona: 60 },
    )
    expect(s[0]).toMatchObject({ user_id: 'ilona', minutes: 180, cost: 180, clients: 2, days: 2 })
    expect(s.find(x => x.user_id === 'ola')).toMatchObject({ minutes: 30, hourly_cost: null, cost: 0 })
    expect(s.find(x => x.user_id === 'nowa')?.minutes).toBe(0)
  })

  it('podpowiada czas z aktywności w panelu minus zapisane', () => {
    const sug = activitySuggestions(
      [
        { day: '2026-11-03', company_id: 'a', seconds: 1800 },
        { day: '2026-11-03', company_id: 'a', seconds: 1800 },
        { day: '2026-11-03', company_id: 'b', seconds: 120 },
        { day: '2026-11-04', company_id: null, seconds: 5000 },
        { day: '2026-11-04', company_id: 'obca', seconds: 5000 },
      ],
      [{ user_id: 'ilona', company_id: 'a', work_date: '2026-11-03', minutes: 20 }],
      new Set(['a', 'b']),
    )
    expect(sug).toEqual([
      { work_date: '2026-11-03', company_id: 'a', activity_minutes: 60, logged_minutes: 20, suggested_minutes: 40 },
    ])
  })

  it('raport widzi właściciel, pracownik biura nie', () => {
    expect(canSeeOfficeProfit('accountant_admin', true)).toBe(true)
    expect(canSeeOfficeProfit('super_admin', false)).toBe(true)
    expect(canSeeOfficeProfit('accountant', false)).toBe(true)
    expect(canSeeOfficeProfit('accountant', true)).toBe(false)
    expect(canSeeOfficeProfit('company_owner', false)).toBe(false)
  })

  it('czas automatyczny staje po 5 minutach bez ruchu i gdy karta jest schowana', () => {
    const t0 = 1_000_000
    expect(autoTickMs(t0, t0 + 5000, t0, true)).toBe(5000)
    expect(autoTickMs(t0, t0 + 5000, t0, false)).toBe(0)
    // ostatni ruch 4 min 58 s temu: liczą się tylko 2 s do granicy 5 minut
    expect(autoTickMs(t0, t0 + 5000, t0 - 298_000, true)).toBe(2000)
    expect(autoTickMs(t0, t0 + 5000, t0 - 400_000, true)).toBe(0)
    // uśpiony komputer: najwyżej 30 s za jednym razem
    expect(autoTickMs(t0, t0 + 3_600_000, t0 + 3_600_000, true)).toBe(30_000)
    expect(autoTickMs(0, t0, t0, true)).toBe(0)
  })

  it('czas liczy się tylko w firmach klientów, nie we własnej firmie biura', () => {
    expect(
      autoTrackedCompanies(
        [
          { company_id: 'klient', role: 'accountant' },
          { company_id: 'biuro', role: 'company_owner' },
          { company_id: 'biuro', role: 'accountant' },
          { company_id: 'klient2', role: 'accountant_admin' },
          { company_id: 'kadry', role: 'hr' },
        ],
        'biuro',
      ),
    ).toEqual(['klient', 'klient2'])
  })

  it('klient, w którym księgowa jest też Właścicielem (dodała go sama), też się liczy', () => {
    const m = [
      { company_id: 'biuro', role: 'company_owner' },
      { company_id: 'biuro', role: 'accountant' },
      { company_id: 'klient', role: 'company_owner' },
      { company_id: 'klient', role: 'accountant' },
    ]
    expect(autoTrackedCompanies(m, 'biuro')).toEqual(['klient'])
    expect(autoTrackedCompanies(m, null)).toEqual(['biuro', 'klient'])
  })

  it('sumy automatyczne trafiają do raportu jako minuty', () => {
    const e = autoAsEntries([
      { user_id: 'a', company_id: 'k', work_date: '2026-12-02', seconds: 3570 },
      { user_id: 'b', company_id: 'k', work_date: '2026-12-02', seconds: 20 },
    ])
    // minuty dokładne; zaokrągla dopiero raport
    expect(e.map(x => Number(x.minutes.toFixed(2)))).toEqual([59.5, 0.33])
    const r = clientProfitReport(
      ['k'],
      [...e, { user_id: 'a', company_id: 'k', work_date: '2026-12-02', minutes: 30 }],
      { k: 300 },
      { a: 50, b: 50 },
    )
    expect(r[0]).toMatchObject({ minutes: 90, effective_rate: 200.37, labor_cost: 74.86 })
  })
})
