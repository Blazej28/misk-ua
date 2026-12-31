import { describe, it, expect } from 'vitest'
import { polishHolidays, workingDaysInMonth, defaultIssueDate } from '@/lib/hr/attendance/calendar'
import { buildSchedule, parseAbsences } from '@/lib/hr/attendance/schedule'
import { computeBill, fmtMoney } from '@/lib/hr/attendance/bill'
import { amountToWords } from '@/lib/hr/attendance/words'
import { parseSimple } from '@/lib/hr/attendance/rows'

describe('kalendarz', () => {
  it('święta 2026 (Wielkanoc 5.04, Boże Ciało 4.06, Wigilia)', () => {
    const h = polishHolidays(2026)
    expect(h.get('2026-04-05')).toBe('Wielkanoc')
    expect(h.get('2026-04-06')).toBe('Poniedziałek Wielkanocny')
    expect(h.get('2026-06-04')).toBe('Boże Ciało')
    expect(h.get('2026-12-24')).toBe('Wigilia Bożego Narodzenia')
    expect(h.size).toBe(14)
  })
  it('dni robocze jak w podsumowaniu wzoru', () => {
    expect(workingDaysInMonth('2026-01')).toBe(20)
    expect(workingDaysInMonth('2026-03')).toBe(22)
    expect(workingDaysInMonth('2026-10')).toBe(22)
    expect(workingDaysInMonth('2026-11')).toBe(20)
    expect(workingDaysInMonth('2026-12')).toBe(21) // 24, 25 czw-pt
  })
  it('data rachunku: 10. dzień kolejnego miesiąca', () => {
    expect(defaultIssueDate('2026-10')).toBe('2026-11-10')
    expect(defaultIssueDate('2026-12')).toBe('2027-01-10')
  })
})

describe('rozkład godzin', () => {
  it('80 h w październiku: 10 dni po 8 h, potem wolne wg harmonogramu', () => {
    const s = buildSchedule({ period: '2026-10', hours: 80 })
    expect(s.total).toBe(80)
    expect(s.days[0]).toMatchObject({ kind: 'work', from: '08:00', to: '16:00', hours: 8 })
    expect(s.days[2]).toMatchObject({ kind: 'weekend', label: 'Sobota – dzień wolny' })
    expect(s.days[13]).toMatchObject({ kind: 'work', hours: 8 }) // 14.10
    expect(s.days[14]).toMatchObject({ kind: 'off_schedule', label: 'Dzień wolny – harmonogram (limit 80 h)' })
  })
  it('48 h od 15.10 równo: po 4 h (jak u Popova)', () => {
    const s = buildSchedule({ period: '2026-10', hours: 48, mode: 'even', contractStart: '2026-10-15' })
    expect(s.days[13].kind).toBe('outside_contract')
    const work = s.days.filter(d => d.kind === 'work')
    expect(work).toHaveLength(12)
    expect(work.every(d => d.hours === 4 && d.to === '12:00')).toBe(true)
  })
  it('święto i urlop nie dostają godzin', () => {
    const s = buildSchedule({ period: '2026-11', hours: 160, absences: parseAbsences('2-3 urlop, 5 wolne') })
    expect(s.days[0].label).toBe('Święto – Wszystkich Świętych')
    expect(s.days[1]).toMatchObject({ kind: 'absence', label: 'Urlop' })
    expect(s.days[4]).toMatchObject({ kind: 'absence', label: 'Dzień wolny' })
    expect(s.missing).toBe(24) // 20 dni roboczych − 3 nieobecne = 17 × 8 = 136
  })
  it('nieobecności z tekstu', () => {
    expect(parseAbsences('5-9 urlop; 12 wolne, 20 L4')).toEqual([
      { from: 5, to: 9, type: 'urlop' },
      { from: 12, to: 12, type: 'wolne' },
      { from: 20, to: 20, type: 'choroba' },
    ])
  })
})

describe('rachunek – zgodny z rachunkami 10.2026', () => {
  const pay = '2026-11-10'
  it('160 h, PIT-2 (Linova)', () => {
    const b = computeBill({ hours: 160, rate: 31.4, birthDate: '1983-06-27', payDate: pay })
    expect(b).toMatchObject({
      gross: 5024,
      zus: 565.7,
      costs: 891.66,
      taxBase: 3567,
      tax: 428.04,
      relief: 300,
      advance: 128,
      health: 401.25,
      net: 3929.05,
    })
  })
  it('80 h (Lysota)', () => {
    const b = computeBill({ hours: 80, rate: 31.4, birthDate: '1994-06-30', payDate: pay })
    expect(b).toMatchObject({
      gross: 2512,
      zus: 282.85,
      costs: 445.83,
      taxBase: 1783,
      tax: 213.96,
      relief: 213.96,
      advance: 0,
      health: 200.62,
      net: 2028.53,
    })
  })
  it('8 h i 48 h (Filatov, Popov)', () => {
    expect(computeBill({ hours: 8, rate: 31.4, birthDate: '1973-07-18', payDate: pay })).toMatchObject({
      zus: 28.29,
      costs: 44.58,
      taxBase: 178,
      net: 202.85,
      health: 20.06,
    })
    expect(computeBill({ hours: 48, rate: 31.4, birthDate: '1966-07-01', payDate: pay })).toMatchObject({
      zus: 169.71,
      costs: 267.5,
      taxBase: 1070,
      net: 1217.12,
      health: 120.37,
    })
  })
  it('przed 26. rokiem życia bez podatku (Antoniuk, Venher)', () => {
    expect(computeBill({ hours: 80, rate: 31.4, birthDate: '2005-07-15', payDate: pay })).toMatchObject({
      under26: true,
      costs: 0,
      taxBase: 0,
      advance: 0,
      net: 2028.53,
    })
    expect(computeBill({ hours: 16, rate: 31.4, birthDate: '2006-08-07', payDate: pay })).toMatchObject({
      gross: 502.4,
      zus: 56.57,
      health: 40.12,
      net: 405.71,
    })
  })
  it('kwoty słownie i format', () => {
    expect(amountToWords(2028.53)).toBe('dwa tysiące dwadzieścia osiem 53/100')
    expect(amountToWords(1217.12)).toBe('tysiąc dwieście siedemnaście 12/100')
    expect(amountToWords(202.85)).toBe('dwieście dwa 85/100')
    expect(amountToWords(3929.05)).toBe('trzy tysiące dziewięćset dwadzieścia dziewięć 05/100')
    expect(amountToWords(12512)).toBe('dwanaście tysięcy pięćset dwanaście 00/100')
    expect(fmtMoney(2028.53)).toBe('2 028,53')
    expect(fmtMoney(251.2)).toBe('251,20')
  })
})

describe('odczyt bez AI', () => {
  const workers = [
    { id: '11111111-1111-4111-8111-111111111111', first_name: 'VOLODYMYR', last_name: 'POPOV' },
    { id: '22222222-2222-4222-8222-222222222222', first_name: 'ALLA', last_name: 'LINOVA' },
  ]
  it('nazwisko, godziny, urlop', () => {
    const r = parseSimple('Popov 48 równo\nLinová 160 urlop 5-9\nKowalski 10', workers)
    expect(r.rows[0]).toMatchObject({ worker_id: workers[0].id, hours: 48, mode: 'even' })
    expect(r.rows[1]).toMatchObject({ worker_id: workers[1].id, hours: 160, absences: '5-9 urlop' })
    expect(r.unmatched).toEqual(['Kowalski 10'])
  })
})

describe('układ losowy 2–10 h', () => {
  for (const [hours, period] of [
    [160, '2026-10'],
    [80, '2026-11'],
    [48, '2026-12'],
    [200, '2026-10'],
    [3, '2026-10'],
  ] as const) {
    it(`${hours} h w ${period}: suma się zgadza, dni od 2 do 10 h, bez weekendów i świąt`, () => {
      const s = buildSchedule({ period, hours, mode: 'random', maxDaily: 10, minDaily: 2, seed: 'osoba-1' })
      expect(s.total).toBe(hours)
      const work = s.days.filter(d => d.hours > 0)
      expect(work.every(d => d.kind === 'work' && d.hours <= 10 && (hours < 2 || d.hours >= 2))).toBe(true)
      expect(s.days.filter(d => d.kind === 'weekend' || d.kind === 'holiday').every(d => d.hours === 0)).toBe(true)
    })
  }
  it('powtarzalny dla tej samej osoby, inny dla innej', () => {
    const a = buildSchedule({ period: '2026-10', hours: 80, mode: 'random', maxDaily: 10, seed: 'a' }).days.map(
      d => d.hours,
    )
    const a2 = buildSchedule({ period: '2026-10', hours: 80, mode: 'random', maxDaily: 10, seed: 'a' }).days.map(
      d => d.hours,
    )
    const b = buildSchedule({ period: '2026-10', hours: 80, mode: 'random', maxDaily: 10, seed: 'b' }).days.map(
      d => d.hours,
    )
    expect(a).toEqual(a2)
    expect(a).not.toEqual(b)
    expect(new Set(a.filter(h => h > 0)).size).toBeGreaterThan(1)
  })
})
