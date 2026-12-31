import { iso, parsePeriod, polishHolidays, weekday } from '@/lib/hr/attendance/calendar'
import { matchWorker, type MonthRow } from '@/lib/hr/attendance/rows'
import {
  daysOf,
  mergeIntoMonth,
  normalizeRows,
  rowTotal,
  sheetTotal,
  type TimesheetRow,
} from '@/lib/hr/timesheets/core'
import { round2 } from '@/lib/utils'
import { hourCost, type AgencyData, type AgencyWorker, type Order, type Placement } from './core'

/**
 * Godziny pracy z projektów – część czysta. Jedna lista na stanowisko (zamówienie) i miesiąc:
 * wpis (biuro albo brygadzista, wtedy ze sprawdzeniem osoba po osobie) → zatwierdzenie przez firmę (stawki się zamrażają) → Kadry (wypłata) i faktura dla firmy.
 */

export type Rates = Pick<Order, 'worker_rate' | 'client_rate' | 'employer_pct' | 'extra_cost'>
export interface AgencySheet {
  id: string
  order_id: string
  period: string
  rows: TimesheetRow[]
  /** submitted – brygadzista wysłał, czeka na sprawdzenie */
  status: 'draft' | 'submitted' | 'approved'
  submitted_at: string | null
  submitted_name: string | null
  /** Uwaga brygadzisty (submitted) albo powód zwrotu (draft) */
  note: string | null
  /** Osoby odhaczone przy sprawdzaniu godzin od brygadzisty */
  checked: string[]
  /** Kto w firmie potwierdził godziny */
  approved_name: string | null
  approved_on: string | null
  rates: Rates | null
  payroll_at: string | null
  invoice_id: string | null
  updated_at: string
}
export interface HoursData {
  sheets: AgencySheet[]
  /** Osoba może przekazać godziny do Kadr */
  payroll: boolean
  /** Osoba może wystawić fakturę */
  invoice: boolean
}

export const orderRates = (o: Order): Rates => ({
  worker_rate: o.worker_rate,
  client_rate: o.client_rate,
  employer_pct: o.employer_pct,
  extra_cost: o.extra_cost,
})

/** Dni miesiąca, w których skierowanie obejmuje tę osobę na tym stanowisku. */
export function allowedDays(placements: Placement[], orderId: string, workerId: string, period: string): boolean[] {
  const mine = placements.filter(p => p.order_id === orderId && p.worker_id === workerId)
  return Array.from({ length: daysOf(period) }, (_, i) => {
    const day = `${period}-${String(i + 1).padStart(2, '0')}`
    return mine.some(p => p.start_date <= day && (!p.end_date || p.end_date >= day))
  })
}

/** Osoby do wpisania godzin: skierowane w tym miesiącu i te, które mają już godziny. */
export function sheetWorkers(
  d: Pick<AgencyData, 'placements' | 'workers'>,
  orderId: string,
  period: string,
  sheet?: AgencySheet,
): AgencyWorker[] {
  return d.workers.filter(
    w =>
      allowedDays(d.placements, orderId, w.id, period).some(Boolean) ||
      sheet?.rows.some(r => r.worker_id === w.id && rowTotal(r) > 0),
  )
}

/** Dni robocze miesiąca (bez weekendów i świąt), ograniczone do skierowania. */
function workDays(period: string, allowed: boolean[]): number[] {
  const p = parsePeriod(period)!
  const holidays = polishHolidays(p.year)
  return allowed.flatMap((ok, i) => {
    const day = iso(p.year, p.month, i + 1)
    const w = weekday(day)
    return ok && w !== 0 && w !== 6 && !holidays.has(day) ? [i] : []
  })
}

/** Suma godzin rozłożona po 8 na dni robocze; to, co się nie zmieści, dochodzi po trochu do kolejnych dni. */
export function spread(total: number, period: string, allowed: boolean[]): number[] {
  const out = allowed.map(() => 0)
  const days = workDays(period, allowed)
  let left = Math.round(total * 4) / 4
  for (const step of [8, 4, 4, 8])
    for (const i of days) {
      const h = Math.min(step, left)
      out[i] += h
      left -= h
    }
  return out
}
export const fullTime = (period: string, allowed: boolean[]) =>
  spread(workDays(period, allowed).length * 8, period, allowed)

const hour = (s: string): number | null => {
  const t = s.trim().replace(',', '.')
  if (/^\d{1,3}(\.\d+)?$/.test(t)) return Number(t)
  const hm = /^(\d{1,2}):(\d{2})$/.exec(t)
  return hm ? Number(hm[1]) + Number(hm[2]) / 60 : t === '' || /^[-–xX]$|^[a-zA-Z]{1,3}$/.test(t) ? 0 : null
}

/**
 * Wklejone z Excela albo z wiadomości. Wiersz to osoba i albo godziny na każdy dzień miesiąca (kolumny z Excela),
 * albo jedna suma („Kowalski Jan 168”), którą rozkładamy na dni robocze.
 */
export function parsePasted(
  text: string,
  workers: AgencyWorker[],
  period: string,
  allowed: (workerId: string) => boolean[],
): { rows: TimesheetRow[]; unmatched: string[]; spread: string[] } {
  const n = daysOf(period)
  const rows: TimesheetRow[] = []
  const unmatched: string[] = []
  const totals: string[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const w = matchWorker(line.replace(/[\t;]/g, ' '), workers)
    const cells = line.split(/[\t;]/)
    const last = cells.findLastIndex(c => /\p{L}{3,}/u.test(c))
    const days = cells.slice(last + 1).map(hour)
    // Ostatnia kolumna ponad liczbę dni to suma
    const daily = cells.length > 1 && days.length >= n && days.slice(0, n).every(h => h !== null && h <= 24)
    const total = /(\d{1,3}(?:[.,]\d+)?)\s*(?:h|godz\.?\p{L}*)?\s*$/iu.exec(line.trim())
    // Nagłówek tabeli (numery dni) i puste wiersze pomijamy
    if (!w) {
      if (cells.length > 1 && days[0] === 1 && days[1] === 2) continue
      if (/\p{L}{3,}/u.test(line) && /\d/.test(line)) unmatched.push(line.trim().slice(0, 60))
      continue
    }
    if (daily) rows.push({ worker_id: w.id, hours: days.slice(0, n) as number[] })
    else if (total && Number(total[1].replace(',', '.')) <= 744) {
      rows.push({
        worker_id: w.id,
        hours: spread(Number(total[1].replace(',', '.')), period, allowed(w.id)),
      })
      totals.push(`${w.first_name} ${w.last_name}`)
    } else unmatched.push(line.trim().slice(0, 60))
  }
  return { rows: normalizeRows(period, rows), unmatched, spread: totals }
}

/** Na co spojrzeć przy sprawdzaniu godzin jednej osoby. */
export function oddities(row: Pick<TimesheetRow, 'hours'>, period: string, allowed: boolean[]): string[] {
  const p = parsePeriod(period)!
  const holidays = polishHolidays(p.year)
  const days = (ok: (h: number, day: string) => boolean) =>
    row.hours.flatMap((h, i) => (h > 0 && ok(h, iso(p.year, p.month, i + 1)) ? [i + 1] : []))
  const list = (d: number[]) => `${d.slice(0, 6).join(', ')}${d.length > 6 ? '…' : ''}`
  const long = days(h => h > 12)
  const free = days((_, day) => weekday(day) === 0 || holidays.has(day))
  const norm = workDays(period, allowed).length * 8
  const total = rowTotal(row)
  return [
    ...(long.length ? [`ponad 12 godzin: dzień ${list(long)}`] : []),
    ...(free.length ? [`niedziela albo święto: dzień ${list(free)}`] : []),
    ...(total > norm ? [`o ${String(round2(total - norm)).replace('.', ',')} godz. więcej niż pełny etat`] : []),
  ]
}

/** Osoby z godzinami, których nikt jeszcze nie odhaczył. */
export const unchecked = (rows: TimesheetRow[], checked: string[]) =>
  rows.filter(r => rowTotal(r) > 0 && !checked.includes(r.worker_id)).map(r => r.worker_id)

export interface Settlement {
  hours: number
  /** Wypłaty brutto */
  pay: number
  /** Pełny koszt ze składkami i dopłatami */
  cost: number
  /** Netto do faktury */
  revenue: number
  left: number | null
}
/** Rozliczenie listy: po zatwierdzeniu według zamrożonych stawek. */
export function settle(order: Order, sheet: Pick<AgencySheet, 'rows' | 'rates'>): Settlement {
  const r = { ...order, ...(sheet.rates ?? {}) }
  const hours = sheetTotal(sheet.rows)
  const c = hourCost(r)
  const revenue = round2(hours * (r.client_rate ?? 0))
  const cost = round2(hours * (c?.total ?? 0))
  return {
    hours,
    pay: round2(hours * (r.worker_rate ?? 0)),
    cost,
    revenue,
    left: c && r.client_rate !== null ? round2(revenue - cost) : null,
  }
}

/**
 * Cofnięcie zatwierdzenia godzin, które są już w Kadrach: zabiera z miesiąca to, co przekazała ta lista (`before` –
 * wszystkie przekazane listy, `after` – bez tej). Wiersz zmieniony potem ręcznie w Kadrach zostaje i trafia do `left`.
 */
export function takeBack(
  existing: MonthRow[],
  before: ReturnType<typeof payrollRows>,
  after: ReturnType<typeof payrollRows>,
): { rows: MonthRow[]; left: string[] } {
  const same = (m: MonthRow, hours: number[]) =>
    m.mode === 'exact' && hours.every((h, i) => (m.days?.find(x => x.day === i + 1)?.hours ?? 0) === h)
  const left: string[] = []
  const rows = existing.flatMap(m => {
    const was = before.find(x => x.worker_id === m.worker_id)
    const now = after.find(x => x.worker_id === m.worker_id)
    if (!was || (now && was.hours.every((h, i) => h === now.hours[i]))) return [m]
    if (!same(m, was.hours)) {
      if (m.hours) left.push(m.worker_id)
      return [m]
    }
    if (now) return mergeIntoMonth([m], [now])
    // Wpisane nieobecności (urlop, L4) zostają w Kadrach
    return m.absences ? [{ ...m, hours: 0, days: [] }] : []
  })
  return { rows, left }
}

/** Godziny osób ze wszystkich zatwierdzonych list miesiąca razem i średnia stawka (przy pracy w kilku projektach). */
export function payrollRows(sheets: Pick<AgencySheet, 'period' | 'rows' | 'rates'>[]) {
  const by = new Map<string, { hours: number[]; pay: number }>()
  for (const s of sheets)
    for (const r of s.rows) {
      if (!rowTotal(r)) continue
      const x = by.get(r.worker_id) ?? { hours: Array(daysOf(s.period)).fill(0) as number[], pay: 0 }
      r.hours.forEach((h, i) => (x.hours[i] = round2(x.hours[i] + h)))
      x.pay += rowTotal(r) * (s.rates?.worker_rate ?? 0)
      by.set(r.worker_id, x)
    }
  return [...by].map(([worker_id, x]) => ({
    worker_id,
    hours: x.hours,
    rate: round2(x.pay / rowTotal(x)),
  }))
}
