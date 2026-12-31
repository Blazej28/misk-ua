/**
 * Licznik miesięcy Małego ZUS Plus (05 90): najwyżej 36 miesięcy w ciągu 60 miesięcy kalendarzowych działalności.
 * Ulga jest dobrowolna, CEIDG jej nie zapisuje, a eZUS nie ma API – dlatego:
 * 1) szacunek: miesiące po okresie preferencyjnym, w których przychód z poprzedniego roku (KPiR w MiSK) mieścił się w limicie
 *    – to górna granica („mógł wykorzystać”), lata bez ksiąg w MiSK są „bez danych”,
 * 2) księgowa raz zatwierdza albo poprawia liczbę wg eZUS (stan na koniec wybranego miesiąca) – można to zmienić w każdej chwili,
 * 3) dalej program dolicza miesiące z pobranych plików KEDU z kodem 05 90.
 * Czysty moduł.
 */
import { MZP_MIN_DAYS, MZP_REVENUE_LIMIT, addMonths, startPeriods } from '@/lib/zus/title-code-advice'

export const MZP_MAX_MONTHS = 36
export const MZP_WINDOW_MONTHS = 60
/** Mały ZUS Plus działa od lutego 2020 r. */
export const MZP_FIRST_MONTH = '2020-02'

export interface MzpEstimate {
  /** miesiące, w których mógł płacić Mały ZUS Plus (przychód z poprzedniego roku w limicie) */
  possible: number
  /** miesiące bez ksiąg za poprzedni rok w MiSK */
  unknown: number
  /** okres szacunku RRRR-MM – RRRR-MM (null, gdy nie ma miesięcy) */
  from: string | null
  to: string
  /** lata bez danych o przychodzie */
  missingYears: number[]
}

function daysActiveIn(year: number, businessStart: string | null): number {
  const to = Date.UTC(year + 1, 0, 1)
  const from = Math.max(businessStart ? Date.parse(`${businessStart}T00:00:00Z`) : 0, Date.UTC(year, 0, 1))
  return Math.max(0, Math.round((to - from) / 86_400_000))
}

/**
 * Szacunek liczby miesięcy Małego ZUS Plus do miesiąca `upTo` włącznie, w oknie ostatnich 60 miesięcy.
 * revenueByYear: przychód z KPiR / ewidencji w danym roku (brak klucza = brak ksiąg w MiSK).
 */
export function estimateMzpMonths(a: {
  businessStart: string | null
  usedUlga: boolean
  revenueByYear: Record<number, number | null | undefined>
  upTo: string
}): MzpEstimate {
  let from = addMonths(a.upTo, -(MZP_WINDOW_MONTHS - 1))
  if (from < MZP_FIRST_MONTH) from = MZP_FIRST_MONTH
  if (a.businessStart) {
    const afterPref = addMonths(startPeriods(a.businessStart, a.usedUlga).prefLast, 1)
    if (afterPref > from) from = afterPref
  }
  let possible = 0
  let unknown = 0
  const missing = new Set<number>()
  for (let m = from; m <= a.upTo; m = addMonths(m, 1)) {
    const prev = Number(m.slice(0, 4)) - 1
    const days = daysActiveIn(prev, a.businessStart)
    if (days < MZP_MIN_DAYS) continue
    const rev = a.revenueByYear[prev]
    if (rev === null || rev === undefined) {
      unknown++
      missing.add(prev)
      continue
    }
    const yearDays = (Date.UTC(prev + 1, 0, 1) - Date.UTC(prev, 0, 1)) / 86_400_000
    if (rev <= (MZP_REVENUE_LIMIT * days) / yearDays) possible++
  }
  return { possible, unknown, from: from <= a.upTo ? from : null, to: a.upTo, missingYears: [...missing].sort() }
}

export interface MzpCounter {
  verified: boolean
  /** wykorzystane miesiące przed miesiącem deklaracji (zatwierdzone + doliczone z plików KEDU) */
  usedBefore: number | null
  /** ile zostało razem z bieżącym miesiącem */
  left: number | null
  /** z ilu plików KEDU doliczono */
  fromKedu: number
}

/** Stan licznika przed miesiącem `month`: zatwierdzona liczba + miesiące 05 90 z pobranych plików KEDU po dacie stanu. */
export function mzpCounter(a: {
  month: string
  baseline: number | null
  baselineUntil: string | null
  keduMonths: { month: string; title_code: string | null }[]
}): MzpCounter {
  if (a.baseline === null || !a.baselineUntil) return { verified: false, usedBefore: null, left: null, fromKedu: 0 }
  const fromKedu = a.keduMonths.filter(
    k => k.title_code === '0590' && k.month > a.baselineUntil! && k.month < a.month,
  ).length
  // stan zatwierdzony na późniejszy miesiąc niż deklaracja – nie odejmujemy, liczymy stan zatwierdzony
  const usedBefore = a.baseline + fromKedu
  return { verified: true, usedBefore, left: Math.max(0, MZP_MAX_MONTHS - usedBefore), fromKedu }
}
