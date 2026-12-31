/**
 * Rozkład godzin na liście obecności.
 *  - tryb „full”: kolejne dni robocze po (domyślnie) 8 h od początku miesiąca, aż do limitu;
 *    pozostałe dni robocze to „Dzień wolny – harmonogram (limit X h)”.
 *  - tryb „even”: godziny rozłożone równo na wszystkie dostępne dni robocze (co 15 minut).
 *  - tryb „random”: nieregularnie, losowo od 2 do 10 h dziennie (pełne godziny), suma zgodna z limitem;
 *    losowanie jest powtarzalne (ziarno: osoba + miesiąc), więc ponowny wydruk daje ten sam układ.
 *  - tryb „exact”: godziny dzień po dniu z wgranej listy obecności (zdjęcie / PDF); dni bez godzin są wolne.
 * Weekendy, święta, urlopy/dni wolne i dni poza okresem umowy ustawiają się same.
 */
import { APP_LOCALE } from '@/lib/country'
import { WEEKDAYS_PL, daysInMonth, iso, parsePeriod, polishHolidays, weekday } from './calendar'

export type AbsenceType = 'urlop' | 'wolne' | 'choroba' | 'nieobecnosc'
export interface Absence {
  from: number
  to: number
  type: AbsenceType
}

export type DayKind = 'work' | 'weekend' | 'holiday' | 'absence' | 'off_schedule' | 'outside_contract'
export interface DayRow {
  date: string
  day: number
  weekday: string
  kind: DayKind
  label: string
  from: string | null
  to: string | null
  hours: number
}

export interface ScheduleInput {
  period: string
  hours: number
  mode?: 'full' | 'even' | 'random' | 'exact'
  /** Ziarno losowania dla trybu „random” – ta sama osoba i miesiąc dają zawsze ten sam układ. */
  seed?: string
  minDaily?: number
  maxDaily?: number
  startTime?: string
  absences?: Absence[]
  contractStart?: string | null
  contractEnd?: string | null
  /** Tryb „exact”: dokładne godziny dzień po dniu (dzień miesiąca → godziny i ewentualnie od–do). */
  exactDays?: { day: number; hours: number; from?: string | null; to?: string | null }[]
}

export interface ScheduleResult {
  days: DayRow[]
  total: number
  availableDays: number
  capacity: number
  /** Godziny, których nie dało się rozpisać (za mało dni roboczych). */
  missing: number
}

export const ABSENCE_LABELS: Record<AbsenceType, string> = {
  urlop: 'Urlop',
  wolne: 'Dzień wolny',
  choroba: 'Choroba',
  nieobecnosc: 'Nieobecność',
}

const ABSENCE_WORDS: [RegExp, AbsenceType][] = [
  [/^(ur|url|urlop\w*|wypocz\w*)$/i, 'urlop'],
  [/^(wol\w*|dw|odb\w*)$/i, 'wolne'],
  [/^(chor\w*|l4|zwol\w*)$/i, 'choroba'],
  [/^(nieob\w*|nb|ns)$/i, 'nieobecnosc'],
]

/** „5-9 urlop, 12 wolne, 20-21 choroba” → lista nieobecności (dni miesiąca). Domyślny typ: urlop. */
export function parseAbsences(text: string | null | undefined, maxDay = 31): Absence[] {
  const out: Absence[] = []
  for (const part of (text ?? '').split(/[,;\n]+/)) {
    const m = /^\s*(\d{1,2})(?:\s*[-–—]\s*(\d{1,2}))?\s*([\p{L}0-9]*)/u.exec(part)
    if (!m) continue
    let from = Number(m[1])
    let to = m[2] ? Number(m[2]) : from
    if (from > to) [from, to] = [to, from]
    if (from < 1 || to > maxDay) continue
    const word = m[3] ?? ''
    const type = ABSENCE_WORDS.find(([re]) => re.test(word))?.[1] ?? 'urlop'
    out.push({ from, to, type })
  }
  return out
}

export function formatAbsences(list: Absence[]): string {
  return list.map(a => `${a.from === a.to ? a.from : `${a.from}-${a.to}`} ${a.type}`).join(', ')
}

function toMinutes(t: string) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim())
  if (!m) return 8 * 60
  return Math.min(23, Number(m[1])) * 60 + Math.min(59, Number(m[2]))
}
const hhmm = (min: number) =>
  `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

export function buildSchedule(input: ScheduleInput): ScheduleResult {
  const p = parsePeriod(input.period)
  if (!p) throw new Error('Nieprawidłowy miesiąc')
  const maxDaily = input.maxDaily && input.maxDaily > 0 ? Math.min(24, input.maxDaily) : 8
  const start = toMinutes(input.startTime || '08:00')
  const hol = polishHolidays(p.year)
  const n = daysInMonth(p.year, p.month)
  const target = Math.max(0, Math.round((Number(input.hours) || 0) * 4)) // w kwadransach

  const days: DayRow[] = []
  const available: number[] = []
  for (let d = 1; d <= n; d++) {
    const date = iso(p.year, p.month, d)
    const wd = weekday(date)
    const row: DayRow = {
      date,
      day: d,
      weekday: WEEKDAYS_PL[wd],
      kind: 'work',
      label: 'Praca',
      from: null,
      to: null,
      hours: 0,
    }
    const absence = (input.absences ?? []).find(a => d >= a.from && d <= a.to)
    if (hol.has(date)) {
      row.kind = 'holiday'
      row.label = `Święto – ${hol.get(date)}`
    } else if (wd === 6 || wd === 0) {
      row.kind = 'weekend'
      row.label = `${WEEKDAYS_PL[wd]} – dzień wolny`
    } else if ((input.contractStart && date < input.contractStart) || (input.contractEnd && date > input.contractEnd)) {
      row.kind = 'outside_contract'
      row.label = 'Poza okresem umowy'
    } else if (absence) {
      row.kind = 'absence'
      row.label = ABSENCE_LABELS[absence.type]
    } else {
      available.push(days.length)
    }
    days.push(row)
  }

  if (input.mode === 'exact') return exactSchedule(days, available, input.exactDays ?? [], start)

  const cap = maxDaily * 4
  const quarters = new Array<number>(available.length).fill(0)
  if (input.mode === 'random' && available.length > 0) {
    randomFill(
      quarters,
      target,
      cap,
      Math.max(1, Math.min(maxDaily, input.minDaily ?? 2)) * 4,
      rng(`${input.seed ?? ''}|${input.period}`),
    )
  } else if (input.mode === 'even' && available.length > 0) {
    const base = Math.floor(target / available.length)
    const extra = target % available.length
    for (let i = 0; i < available.length; i++) quarters[i] = Math.min(cap, base + (i < extra ? 1 : 0))
  } else {
    let left = target
    for (let i = 0; i < available.length && left > 0; i++) {
      quarters[i] = Math.min(cap, left)
      left -= quarters[i]
    }
  }

  let placed = 0
  const limitLabel = `Dzień wolny – harmonogram (limit ${fmtHours(target / 4)} h)`
  available.forEach((idx, i) => {
    const q = quarters[i]
    const row = days[idx]
    if (q > 0) {
      row.hours = q / 4
      row.from = hhmm(start)
      row.to = hhmm(start + q * 15)
      placed += q
    } else {
      row.kind = 'off_schedule'
      row.label = limitLabel
    }
  })

  return {
    days,
    total: placed / 4,
    availableDays: available.length,
    capacity: available.length * maxDaily,
    missing: Math.max(0, (target - placed) / 4),
  }
}

/**
 * Lista „dzień po dniu” z wgranego dokumentu: godziny trafiają dokładnie w te dni, które są na liście
 * (także w sobotę, gdy ktoś wtedy pracował). Dni poza okresem umowy zostają puste.
 */
function exactSchedule(
  days: DayRow[],
  available: number[],
  exact: NonNullable<ScheduleInput['exactDays']>,
  start: number,
): ScheduleResult {
  const byDay = new Map<number, (typeof exact)[number]>()
  for (const e of exact) if ((Number(e.hours) || 0) > 0) byDay.set(Number(e.day), e)
  let placed = 0
  let missing = 0
  for (const row of days) {
    const e = byDay.get(row.day)
    if (!e) continue
    const q = Math.round(Math.min(24, Number(e.hours)) * 4)
    if (row.kind === 'outside_contract') {
      missing += q
      continue
    }
    row.kind = 'work'
    row.label = 'Praca'
    row.hours = q / 4
    const valid = (t?: string | null) => !!t && /^\d{1,2}:\d{2}$/.test(t)
    row.from = valid(e.from) ? hhmm(toMinutes(e.from!)) : hhmm(start)
    row.to = valid(e.to) ? hhmm(toMinutes(e.to!)) : hhmm(toMinutes(row.from) + q * 15)
    placed += q
  }
  for (const idx of available) {
    const row = days[idx]
    if (row.kind === 'work' && row.hours === 0) {
      row.kind = 'off_schedule'
      row.label = 'Dzień wolny'
    }
  }
  return {
    days,
    total: placed / 4,
    availableDays: available.length,
    capacity: days.length * 24,
    missing: missing / 4,
  }
}

export function fmtHours(h: number) {
  return Number.isInteger(h) ? String(h) : h.toLocaleString(APP_LOCALE, { maximumFractionDigits: 2 })
}

/** Prosty powtarzalny generator liczb losowych (mulberry32) z ziarnem z tekstu. */
export function rng(seed: string) {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Losowy rozkład (w kwadransach): wybiera losowo część dni, każdy dostaje od `min` do `cap`,
 * pozostałe godziny dokładane po pełnej godzinie w losowe dni. Gdy limit nie mieści się
 * w dniach po `cap`, wszystkie dni dostają `cap` (reszta wraca jako „missing”).
 */
function randomFill(q: number[], target: number, cap: number, min: number, rand: () => number) {
  const n = q.length
  if (target <= 0) return
  if (target >= n * cap) {
    q.fill(cap)
    return
  }
  if (target <= min) {
    q[Math.floor(rand() * n)] = target
    return
  }
  const kMin = Math.max(1, Math.ceil(target / cap))
  const kMax = Math.max(kMin, Math.min(n, Math.floor(target / min)))
  // liczba dni pracy: losowo, ale zwykle bliżej środka przedziału
  const k = kMin + Math.round(((rand() + rand()) / 2) * (kMax - kMin))
  const idx = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[idx[i], idx[j]] = [idx[j], idx[i]]
  }
  const chosen = idx.slice(0, k)
  for (const i of chosen) q[i] = min
  let left = target - k * min
  // dokładanie po godzinie (4 kwadranse), ostatnia reszta w kwadransach
  let guard = 0
  while (left > 0 && guard++ < 100000) {
    const open = chosen.filter(i => q[i] < cap)
    if (!open.length) break
    const i = open[Math.floor(rand() * open.length)]
    const add = Math.min(4, left, cap - q[i])
    q[i] += add
    left -= add
  }
}
