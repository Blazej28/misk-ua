/**
 * Wymiar urlopu wypoczynkowego (Kodeks pracy art. 154–158) – czysta logika.
 * - 20 dni przy stażu poniżej 10 lat, 26 dni od 10 lat (w roku osiągnięcia 10 lat – 26 dni),
 * - do stażu wlicza się szkołę (zasadnicza zawodowa 3 lata, średnia zawodowa 5, średnia ogólnokształcąca 4,
 *   policealna 6, wyższa 8) i poprzednie okresy zatrudnienia (historia ubezpieczeń),
 * - zatrudnienie od/do środka roku: proporcjonalnie, 1/12 za każdy rozpoczęty miesiąc, w górę do pełnego dnia,
 * - niepełny etat: proporcjonalnie, w górę do pełnego dnia,
 * - urlop zaległy z poprzedniego roku trzeba udzielić do 30 września.
 */
import { workingDays } from '@/lib/hr/payroll-engine'
import { todayInCountry } from '@/lib/today'

export const EDUCATION_LEVELS = [
  { value: 'vocational', label: 'Zasadnicza zawodowa / branżowa I stopnia', years: 3 },
  { value: 'secondary_vocational', label: 'Średnia zawodowa / technikum', years: 5 },
  { value: 'secondary_general', label: 'Średnia ogólnokształcąca', years: 4 },
  { value: 'post_secondary', label: 'Policealna', years: 6 },
  { value: 'higher', label: 'Wyższa', years: 8 },
] as const

export const educationYears = (level: string | null | undefined) =>
  EDUCATION_LEVELS.find(e => e.value === level)?.years ?? 0

export interface VacationInput {
  year: number
  hireDate: string | null
  endDate: string | null
  /** etat, np. 0.5 */
  fte: number
  education: string | null
  /** okresy poprzedniego zatrudnienia (historia ubezpieczeń) */
  priorPeriods: { from: string; to: string | null }[]
  /** urlopy wypoczynkowe (od–do) w roku i w roku poprzednim */
  vacations: { from: string; to: string }[]
  /** dzień, na który liczymy „zaplanowane” (domyślnie dziś) */
  today?: string
}

export interface VacationResult {
  year: number
  seniorityYears: number
  base: 20 | 26
  /** data osiągnięcia 10 lat stażu (gdy w przyszłości lub w tym roku) */
  tenYearsOn: string | null
  entitlement: number
  carryOver: number
  used: number
  planned: number
  remaining: number
  notes: string[]
}

const DAY = 86_400_000
const t = (s: string) => new Date(`${s}T00:00:00Z`).getTime()
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Suma dni w okresach (bez nakładania się), do dnia `until`. */
function daysInPeriods(periods: { from: string; to: string | null }[], until: string): number {
  const ranges = periods
    .map(p => [t(p.from), Math.min(t(p.to ?? until), t(until))] as const)
    .filter(([a, b]) => b >= a)
    .sort((x, y) => x[0] - y[0])
  let total = 0
  let curA = -Infinity
  let curB = -Infinity
  for (const [a, b] of ranges) {
    if (a > curB + DAY) {
      if (curB >= curA && curA > -Infinity) total += (curB - curA) / DAY + 1
      curA = a
      curB = b
    } else curB = Math.max(curB, b)
  }
  if (curA > -Infinity) total += (curB - curA) / DAY + 1
  return total
}

/** Rozpoczęte miesiące zatrudnienia w roku. */
function monthsInYear(year: number, from: string | null, to: string | null): number {
  const a = from && from > `${year}-01-01` ? from : `${year}-01-01`
  const b = to && to < `${year}-12-31` ? to : `${year}-12-31`
  if (a > b) return 0
  return Number(b.slice(5, 7)) - Number(a.slice(5, 7)) + 1
}

function yearEntitlement(
  i: VacationInput,
  year: number,
): { days: number; base: 20 | 26; seniority: number; tenYearsOn: string | null } {
  const eduDays = educationYears(i.education) * 365.25
  const allPeriods = [...i.priorPeriods, ...(i.hireDate ? [{ from: i.hireDate, to: i.endDate }] : [])]
  const endOfYear = `${year}-12-31`
  const seniorityDaysAtEnd = eduDays + daysInPeriods(allPeriods, endOfYear)
  const seniorityNow = eduDays + daysInPeriods(allPeriods, `${year}-01-01`)
  const need = 10 * 365.25
  let tenYearsOn: string | null = null
  if (seniorityNow < need && seniorityDaysAtEnd >= need)
    tenYearsOn = iso(t(endOfYear) - (seniorityDaysAtEnd - need) * DAY)
  const base: 20 | 26 = seniorityDaysAtEnd >= need ? 26 : 20
  const months = monthsInYear(year, i.hireDate, i.endDate)
  const fte = i.fte > 0 && i.fte <= 1 ? i.fte : 1
  const days = months === 0 ? 0 : Math.ceil((base * fte * months) / 12)
  return { days, base, seniority: Math.floor(seniorityDaysAtEnd / 365.25), tenYearsOn }
}

function usedIn(i: VacationInput, year: number, until?: string) {
  let n = 0
  for (const v of i.vacations) {
    const a = v.from > `${year}-01-01` ? v.from : `${year}-01-01`
    let b = v.to < `${year}-12-31` ? v.to : `${year}-12-31`
    if (until && b > until) b = until
    if (a <= b) n += workingDays(a, b)
  }
  return n
}

export function vacationBalance(i: VacationInput): VacationResult {
  const today = i.today ?? todayInCountry()
  const cur = yearEntitlement(i, i.year)
  const prev = yearEntitlement(i, i.year - 1)
  const prevUsed = usedIn(i, i.year - 1)
  const carryOver = Math.max(0, prev.days - prevUsed)
  const usedAll = usedIn(i, i.year)
  const usedToDate = today >= `${i.year}-12-31` ? usedAll : today < `${i.year}-01-01` ? 0 : usedIn(i, i.year, today)
  const notes: string[] = []
  if (cur.tenYearsOn) notes.push(`10 lat stażu ${cur.tenYearsOn.split('-').reverse().join('.')} – od tego roku 26 dni`)
  if (carryOver > 0 && today <= `${i.year}-09-30`)
    notes.push(`Zaległy urlop ${carryOver} dni trzeba udzielić do 30.09.${i.year}`)
  if (!i.education) notes.push('Brak wykształcenia w kartotece – staż liczony bez szkoły')
  if (i.fte < 1) notes.push(`Niepełny etat (${i.fte}) – wymiar proporcjonalny`)
  return {
    year: i.year,
    seniorityYears: cur.seniority,
    base: cur.base,
    tenYearsOn: cur.tenYearsOn,
    entitlement: cur.days,
    carryOver,
    used: usedToDate,
    planned: usedAll - usedToDate,
    remaining: cur.days + carryOver - usedAll,
    notes,
  }
}
