/**
 * Uzupełnienie po audycie (P3): „dzisiaj” w kraju wersji, a nie w UTC. O 00:30 w Polsce w UTC jest jeszcze wczoraj.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { todayInCountry } from '@/lib/today'
import { checkDates } from '@/lib/bank/dates'
import { syncMonths } from '@/lib/it-projects/server'
import { obligationStatus } from '@/lib/tax/match'

/** Miejsca, które celowo zostają przy UTC: rozliczenia za program i zużycie liczą doby i miesiące w UTC także w bazie. */
const UTC_OK = [
  /^app\/(api\/)?nimda\//,
  /^app\/api\/(obsluga|billing|company-modules)\//,
  /^components\/(super-admin|nimda)\//,
  /^components\/client-comm\/billing-admin\.tsx$/,
  /^lib\/(super-admin|service-panel|comm-billing|referral-program|enable-banking)\//,
  /^lib\/modules\/addons-server\.ts$/,
  /^lib\/office\/office-invoicing\.ts$/,
  /^lib\/si-msk\/cost-report\.ts$/,
  // foldery plików, nie daty dla użytkownika
  /^lib\/(client-comm\/files|voice\/store)\.ts$/,
  // opis w komentarzu
  /^lib\/today\.ts$/,
]

/** Wyjątki tylko dla zapisu przez `now` albo funkcję pomocniczą. */
const UTC_OK_NOW = [
  // foldery i nazwy plików w magazynie, nie daty dla użytkownika
  /^app\/api\/vehicles\/\[id\]\/documents\/route\.ts$/,
  /^lib\/documents\/ingest\.ts$/,
  // zakres pobierania interpretacji z wyszukiwarki EUREKA (nocny automat): brakujący dzień dobiera następny przebieg
  /^lib\/kompendium\/(wis|rulings)\.ts$/,
  // panel stanu systemu tylko dla superadmina: koszty i zużycie w dobach UTC, jak w bazie
  /^lib\/nimda\/mission-control-server\.ts$/,
]

/** Czy kod bierze „dzisiaj” z UTC przez zmienną `now` albo przez funkcję, która obcina toISOString(). */
function utcToday(src: string): boolean {
  if (/\b(now|new Date\(now\))\s*\.toISOString\(\)\s*\.(slice\(0, ?(4|7|8|10)\)|split\('T'\)\[0\])/.test(src))
    return true
  if (/\bnow = new Date\(\)\.toISOString\(\)/.test(src) && /\bnow\.slice\(0, ?(4|7|8|10)\)/.test(src)) return true
  const helpers = [
    ...[
      ...src.matchAll(/const (\w+) = \((\w+): Date\)(?:: string)? => \2\.toISOString\(\)\.slice\(0, ?(?:7|10)\)/g),
    ].map(m => m[1]),
    ...(/\bisoDay\b[^;]*?from '@\/lib\/(aml\/core|compliance\/engine)'/.test(src) ? ['isoDay'] : []),
  ]
  return helpers.some(h => new RegExp(`\\b${h}\\((new Date\\((now)?\\)|now)\\)`).test(src))
}

afterEach(() => vi.useRealTimers())

describe('dzisiaj w kraju wersji', () => {
  it.each([
    ['zima, 00:30', '2026-12-30T23:30:00Z', '2026-12-31'],
    ['lato, 01:30', '2026-07-14T23:30:00Z', '2026-07-15'],
    ['Nowy Rok, 00:30', '2026-12-31T23:30:00Z', '2027-01-01'],
    ['południe', '2026-12-30T11:00:00Z', '2026-12-30'],
  ])('%s', (_n, now, day) => {
    vi.useFakeTimers({ now: new Date(now) })
    expect(todayInCountry()).toBe(day)
  })

  it('termin z wczoraj jest po terminie już tuż po północy', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T23:30:00Z') })
    expect(obligationStatus(100, 0, '2026-12-30')).toBe('overdue')
    expect(obligationStatus(100, 0, '2026-12-31')).toBe('pending')
  })

  it('miesiące kosztów projektów i daty z wyciągu tuż po północy', () => {
    const now = new Date('2026-12-31T23:30:00Z')
    vi.useFakeTimers({ now })
    expect(syncMonths(false, now)).toEqual(['2026-12', '2027-01'])
    // dzisiejsza operacja i jutrzejsza data waluty mieszczą się w okresie, pojutrze już nie
    const { transactions } = checkDates([{ booking_date: '2027-01-02' }, { booking_date: '2027-01-03' }], null)
    expect(transactions.map(t => !!t.suspicious)).toEqual([false, true])
  })

  const sources = (skip: RegExp[]) =>
    execFileSync('grep', ['-rl', 'toISOString()\\|isoDay', 'app', 'lib', 'components', '--include=*.ts*'], {
      encoding: 'utf8',
      maxBuffer: 1 << 24,
    })
      .split('\n')
      .filter(f => f && ![...UTC_OK, ...skip].some(r => r.test(f)))
      .map(f => ({ f, src: readFileSync(f, 'utf8') }))

  it('ekrany i trasy biorą dzisiejszą datę z todayInCountry(), nie z UTC', () => {
    const bad = sources([]).filter(({ src }) =>
      /new Date\(\)\s*\.toISOString\(\)\s*\.(slice\(\d, ?(4|7|8|10)\)|split\('T'\)\[0\])/.test(src),
    )
    expect(bad.map(x => x.f)).toEqual([])
  })

  it('to samo zapisane przez zmienną now albo funkcję pomocniczą', () => {
    expect(
      sources(UTC_OK_NOW)
        .filter(({ src }) => utcToday(src))
        .map(x => x.f),
    ).toEqual([])
  })

  it.each([
    'const d = now.toISOString().slice(0, 10)',
    'const d = new Date(now).toISOString().slice(0, 7)',
    'const now = new Date().toISOString()\nconst today = now.slice(0, 10)',
    'const iso = (d: Date) => d.toISOString().slice(0, 10)\nconst today = iso(new Date())',
    "import { isoDay } from '@/lib/aml/core'\nconst today = isoDay(new Date())",
  ])('strażnik łapie: %s', src => expect(utcToday(src)).toBe(true))

  it.each([
    'const at = now.toISOString()',
    'const now = today()\nconst year = now.slice(0, 4)',
    'const iso = (d: Date) => d.toISOString().slice(0, 10)\nconst next = iso(new Date(Date.UTC(y, m, 1)))',
  ])('strażnik przepuszcza: %s', src => expect(utcToday(src)).toBe(false))
})
