/**
 * Kontrola dat operacji z wyciągu PDF (odczyt AI potrafi pomylić rok albo zamienić dzień z miesiącem).
 * Okres wyciągu bierzemy z nagłówka PDF, a gdy go nie ma — z daty w nazwie pliku (np. …_20260131…pdf = styczeń 2026).
 * Data spoza okresu: jeśli zamiana dnia z miesiącem albo rok z okresu daje datę w okresie — poprawiamy i ostrzegamy;
 * w przeciwnym razie operacja jest „do weryfikacji” (odznaczona w podglądzie).
 */
import { todayInCountry } from '@/lib/today'

export interface Period {
  from: string
  to: string
}

const DAY = 86_400_000
const iso = (d: Date) => d.toISOString().slice(0, 10)
const valid = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && iso(new Date(s)) === s
const pl = (s: string) => s.split('-').reverse().join('.')

/** Okres z daty w nazwie pliku: …_20260131… → 2026-01-01 … 2026-01-31. */
export function periodFromFileName(name: string | null | undefined): Period | null {
  const m = (name ?? '').match(/(?:^|[^0-9])(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])/)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const end = new Date(Date.UTC(y, mo, 0))
  return { from: `${m[1]}-${m[2]}-01`, to: iso(end) }
}

export interface DateCheck<T> {
  transactions: (T & { suspicious?: boolean })[]
  corrected: string[]
  suspicious: number
}

/** Poprawia oczywiste pomyłki w datach i oznacza operacje spoza okresu. Tolerancja: kilka dni na przełomie miesięcy. */
export function checkDates<T extends { booking_date: string }>(
  list: T[],
  period: Period | null,
  today = todayInCountry(),
): DateCheck<T> {
  const corrected: string[] = []
  let suspicious = 0
  const lo = period ? iso(new Date(Date.parse(period.from) - 5 * DAY)) : null
  const hi = period
    ? iso(new Date(Math.min(Date.parse(period.to) + 5 * DAY, Date.parse(today) + DAY)))
    : iso(new Date(Date.parse(today) + DAY))
  const inside = (d: string) => valid(d) && (!lo || d >= lo) && d <= hi

  const transactions = list.map(t => {
    const d = t.booking_date
    if (inside(d)) return t
    const [y, m, day] = d.split('-')
    const options: string[] = []
    if (Number(day) <= 12) options.push(`${y}-${day}-${m}`) // zamiana dnia z miesiącem
    if (period) {
      for (const py of new Set([period.from.slice(0, 4), period.to.slice(0, 4)])) {
        options.push(`${py}-${m}-${day}`) // zły rok
        if (Number(day) <= 12) options.push(`${py}-${day}-${m}`)
      }
    }
    const fix = options.find(inside)
    if (fix) {
      corrected.push(`${pl(d)} → ${pl(fix)}`)
      return { ...t, booking_date: fix }
    }
    suspicious++
    return { ...t, suspicious: true }
  })
  return { transactions, corrected, suspicious }
}

/** Ostrzeżenia do podglądu. */
export function dateWarnings(c: { corrected: string[]; suspicious: number }, period: Period | null): string[] {
  const w: string[] = []
  if (c.corrected.length) {
    const list =
      c.corrected.slice(0, 5).join(', ') + (c.corrected.length > 5 ? ` i ${c.corrected.length - 5} innych` : '')
    w.push(
      `Poprawiono daty spoza okresu wyciągu (pomyłka odczytu roku albo dnia z miesiącem): ${list}. Sprawdź je w podglądzie.`,
    )
  }
  if (c.suspicious) {
    w.push(
      `${c.suspicious} operacji ma datę ${period ? `spoza okresu wyciągu (${pl(period.from)} – ${pl(period.to)})` : 'w przyszłości'} — są odznaczone jako „do weryfikacji”. Zaznacz je tylko, jeśli data jest prawidłowa.`,
    )
  }
  return w
}
