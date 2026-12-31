import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'

/** Miesiące rozliczeniowe w formacie YYYY-MM liczone z dzisiejszej daty (czas polski). */

const NAMES = [
  'Січень',
  'Лютий',
  'Березень',
  'Квітень',
  'Травень',
  'Червень',
  'Липень',
  'Серпень',
  'Вересень',
  'Жовтень',
  'Листопад',
  'Грудень',
]

/** Bieżący miesiąc w strefie Europe/Warsaw, np. "2026-11". */
export function currentMonth(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now)
  const y = parts.find(p => p.type === 'year')?.value
  const m = parts.find(p => p.type === 'month')?.value
  return `${y}-${m}`
}

/** Przesuwa miesiąc o `delta` (może być ujemne). */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** "2026-11" → "Listopad 2026". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  if (!y || !m) return month
  return `${NAMES[m - 1]} ${y}`
}

/** "2026-11" → "listopad 2026" (do wstawienia w zdanie). */
export function monthLabelLower(month: string): string {
  return monthLabel(month).toLocaleLowerCase(APP_LOCALE)
}

/** Ostatnie `count` miesięcy od bieżącego wstecz, do list wyboru. */
export function recentMonths(count = 12, from: string = currentMonth()): { value: string; label: string }[] {
  return Array.from({ length: count }, (_, i) => {
    const value = shiftMonth(from, -i)
    return { value, label: monthLabel(value) }
  })
}

/** Pierwszy i ostatni dzień miesiąca jako YYYY-MM-DD. */
export function monthRange(month: string): { from: string; to: string } {
  const next = shiftMonth(month, 1)
  const [ny, nm] = next.split('-').map(Number)
  const last = new Date(Date.UTC(ny, nm - 1, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` }
}
