import { isWorkingDay, nextWorkingDay } from '@/lib/tax/deadlines'

/**
 * Deterministyczny silnik terminów obowiązków (moduł „AI Opiekun i Kontroler Księgowości”).
 * Terminy liczy kod, a nie model językowy. Dni ustawowo wolne i soboty – z lib/tax/deadlines.ts (PL).
 * Bez importów serwerowych – testy w tests/compliance-engine.test.ts.
 */

/** Jak liczyć termin od zdarzenia. */
export type DueSpec =
  /** N dni kalendarzowych; gdy ostatni dzień wypada w sobotę lub dzień wolny – następny dzień roboczy
   *  (Ordynacja podatkowa art. 12 § 5, Kodeks cywilny art. 115). */
  | { kind: 'days'; days: number }
  /** N dni z pominięciem sobót i dni ustawowo wolnych od pracy (np. CRBR: art. 60 ust. 2 ustawy AML). */
  | { kind: 'working_days'; days: number }
  /** N miesięcy (ten sam dzień miesiąca; gdy go brak – ostatni dzień miesiąca), z przesunięciem jak wyżej. */
  | { kind: 'months'; months: number }

export const isoDay = (d: Date) => d.toISOString().slice(0, 10)

export function addDaysIso(dateIso: string, n: number): string {
  return isoDay(new Date(new Date(dateIso + 'T12:00:00Z').getTime() + n * 86_400_000))
}

/** Dzień, w którym upływa termin liczony od zdarzenia `from` (data ISO RRRR-MM-DD). */
export function dueDate(from: string, spec: DueSpec): string {
  if (spec.kind === 'days') return nextWorkingDay(addDaysIso(from, spec.days))
  if (spec.kind === 'working_days') {
    let d = from
    let left = spec.days
    while (left > 0) {
      d = addDaysIso(d, 1)
      if (isWorkingDay(d)) left--
    }
    return d
  }
  const [y, m, day] = from.split('-').map(Number)
  const total = y * 12 + (m - 1) + spec.months
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate()
  const d = `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
  return nextWorkingDay(d)
}

/** Liczba dni od `today` do `date` (ujemna = po terminie). */
export function daysBetween(today: string, date: string): number {
  return Math.round((new Date(date + 'T12:00:00Z').getTime() - new Date(today + 'T12:00:00Z').getTime()) / 86_400_000)
}

/**
 * Zalecany termin: kilka dni przed ustawowym, ale nie wcześniej niż zdarzenie i nie w dzień wolny
 * (cofamy się do poprzedniego dnia roboczego).
 */
export function recommendedDate(trigger: string | null, due: string, daysBefore: number): string {
  let d = addDaysIso(due, -Math.max(0, daysBefore))
  while (!isWorkingDay(d)) d = addDaysIso(d, -1)
  if (trigger && d < trigger) return trigger
  return d
}

/** Opis sposobu liczenia terminu – do pokazania obok daty. */
export function dueSpecText(spec: DueSpec, fromLabel: string): string {
  if (spec.kind === 'working_days') return `${spec.days} dni od ${fromLabel}, bez sobót i dni ustawowo wolnych od pracy`
  if (spec.kind === 'months') return `${spec.months} miesięcy od ${fromLabel}`
  return `${spec.days} dni od ${fromLabel} (gdy koniec wypada w sobotę lub dzień wolny – następny dzień roboczy)`
}
