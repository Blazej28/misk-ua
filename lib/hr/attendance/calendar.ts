/**
 * Kalendarz do list obecności: dni ustawowo wolne w Polsce (ustawa o dniach wolnych od pracy,
 * od 2025 r. także Wigilia 24 grudnia), nazwy dni tygodnia i miesięcy.
 * Daty jako tekst RRRR-MM-DD, liczone w UTC, żeby strefa czasowa nie przesuwała dni.
 */

export const MONTHS_PL = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
]
export const WEEKDAYS_PL = ['Niedziela', 'Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota']

const pad = (n: number) => String(n).padStart(2, '0')
export const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`

function addDays(y: number, m: number, d: number, add: number) {
  const t = new Date(Date.UTC(y, m - 1, d + add))
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

/** Niedziela Wielkanocna (algorytm Meeusa/Jonesa/Butchera). */
export function easterSunday(year: number): { m: number; d: number } {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return { m: month, d: day }
}

/** Dni ustawowo wolne od pracy w danym roku: data → nazwa. */
export function polishHolidays(year: number): Map<string, string> {
  const e = easterSunday(year)
  const list: [string, string][] = [
    [iso(year, 1, 1), 'Nowy Rok'],
    [iso(year, 1, 6), 'Święto Trzech Króli'],
    [addDays(year, e.m, e.d, 0), 'Wielkanoc'],
    [addDays(year, e.m, e.d, 1), 'Poniedziałek Wielkanocny'],
    [iso(year, 5, 1), 'Święto Pracy'],
    [iso(year, 5, 3), 'Święto Konstytucji 3 Maja'],
    [addDays(year, e.m, e.d, 49), 'Zielone Świątki'],
    [addDays(year, e.m, e.d, 60), 'Boże Ciało'],
    [iso(year, 8, 15), 'Wniebowzięcie NMP'],
    [iso(year, 11, 1), 'Wszystkich Świętych'],
    [iso(year, 11, 11), 'Narodowe Święto Niepodległości'],
    [iso(year, 12, 25), 'Boże Narodzenie (pierwszy dzień)'],
    [iso(year, 12, 26), 'Boże Narodzenie (drugi dzień)'],
  ]
  if (year >= 2025) list.push([iso(year, 12, 24), 'Wigilia Bożego Narodzenia'])
  return new Map(list)
}

export function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function weekday(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

export function parsePeriod(period: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period)
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null
}

/** Domyślna data rachunku: 10. dzień następnego miesiąca (jak w dotychczasowych rachunkach). */
export function defaultIssueDate(period: string) {
  const p = parsePeriod(period)
  if (!p) return ''
  return p.month === 12 ? iso(p.year + 1, 1, 10) : iso(p.year, p.month + 1, 10)
}

/** Liczba dni roboczych (pn.–pt. bez świąt) w miesiącu – wymiar przy pełnym etacie to 8 h × ta liczba. */
export function workingDaysInMonth(period: string) {
  const p = parsePeriod(period)
  if (!p) return 0
  const hol = polishHolidays(p.year)
  let n = 0
  for (let d = 1; d <= daysInMonth(p.year, p.month); d++) {
    const date = iso(p.year, p.month, d)
    const wd = weekday(date)
    if (wd !== 0 && wd !== 6 && !hol.has(date)) n++
  }
  return n
}

export const plDate = (isoDate: string) => isoDate.split('-').reverse().join('-')
