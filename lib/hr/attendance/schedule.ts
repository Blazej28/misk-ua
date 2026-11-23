/**
 * Rozkład godzin na liście obecności.
 *  - tryb „full”: kolejne dni robocze po (domyślnie) 8 h od początku miesiąca, aż do limitu;
 *    pozostałe dni robocze to „Dzień wolny – harmonogram (limit X h)”.
 *  - tryb „even”: godziny rozłożone równo na wszystkie dostępne dni robocze (co 15 minut).
 * Weekendy, święta, urlopy/dni wolne i dni poza okresem umowy ustawiają się same.
 */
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
  mode?: 'full' | 'even'
  maxDaily?: number
  startTime?: string
  absences?: Absence[]
  contractStart?: string | null
  contractEnd?: string | null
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
const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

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
    const row: DayRow = { date, day: d, weekday: WEEKDAYS_PL[wd], kind: 'work', label: 'Praca', from: null, to: null, hours: 0 }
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

  const cap = maxDaily * 4
  const quarters = new Array<number>(available.length).fill(0)
  if (input.mode === 'even' && available.length > 0) {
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

export function fmtHours(h: number) {
  return Number.isInteger(h) ? String(h) : h.toLocaleString('pl-PL', { maximumFractionDigits: 2 })
}
