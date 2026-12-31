/**
 * Składki ZUS właściciela firmy (przedsiębiorcy) i składka zdrowotna — kwoty miesięczne.
 * Parametry na 2026 r.: minimalne wynagrodzenie 4806 zł, prognozowane przeciętne wynagrodzenie 9420 zł
 * (podstawa „dużego” ZUS 60% = 5652 zł), preferencyjna podstawa 30% minimalnego = 1441,80 zł,
 * zdrowotna min. od lutego 2026 9% × 4806 zł = 432,54 zł (styczeń 2026: 314,96 zł – rok składkowy 2025), ryczałt: 498,35 / 830,58 / 1495,04 zł.
 * Parametry na 2027 r.: minimalne 4950 zł (Dz.U. 2026 poz. 1213), prognozowane przeciętne 10 033 zł (M.P. 2026 poz. 1098)
 * → podstawa 60% = 6019,80 zł, preferencyjna 30% × 4950 = 1485,00 zł; zdrowotna min. od lutego 2027 445,50 zł.
 * Rok bierzemy z miesiąca rozliczenia (zusParams), nie z daty uruchomienia programu.
 * Księgowa może nadpisać podstawę i kwoty na ekranie Rozliczenie miesiąca.
 */

import { APP_LOCALE } from '@/lib/country'
import { healthRyczaltAmounts, pitParams, pitParamsExact, healthMinForMonth } from '@/lib/pit/params'
import { round2 } from '@/lib/utils'
import { taxDueDate } from '@/lib/tax/due-dates'

export type ZusVariant = 'duzy' | 'preferencyjny' | 'ulga_na_start' | 'brak'

export const ZUS_VARIANT_LABELS: Record<ZusVariant, string> = {
  duzy: 'Pełny ZUS',
  preferencyjny: 'Preferencyjny (pierwsze 24 miesiące)',
  ulga_na_start: 'Ulga na start (tylko zdrowotna)',
  brak: 'Bez składek społecznych (np. etat, emeryt)',
}

export interface ZusParams {
  minWage: number
  /** najwyższa podstawa dobrowolnego chorobowego */
  sicknessCap: number
  bigBase: number
  prefBase: number
  rates: { emerytalna: number; rentowa: number; chorobowa: number; wypadkowa: number; fp: number }
  healthMin: number
  healthRyczalt: { upTo60k: number; upTo300k: number; above300k: number }
  /** true = kwoty ryczałtu to symulacja (brak komunikatu GUS) – nie do deklaracji */
  healthRyczaltSimulated?: boolean
}

const ZUS_RATES = { emerytalna: 0.1952, rentowa: 0.08, chorobowa: 0.0245, wypadkowa: 0.0167, fp: 0.0245 }

/**
 * Najwyższa miesięczna podstawa dobrowolnego chorobowego: 250% prognozowanego przeciętnego wynagrodzenia
 * (art. 20 ust. 3 ustawy o systemie ubezpieczeń społecznych; M.P. 2025 poz. 1216, M.P. 2026 poz. 1120).
 */
const SICKNESS_CAP: Record<number, number> = { 2026: 23_550, 2027: 25_082.5 }
export function voluntarySicknessCap(year: number): number {
  const years = Object.keys(SICKNESS_CAP).map(Number)
  return SICKNESS_CAP[year] ?? SICKNESS_CAP[year < Math.min(...years) ? Math.min(...years) : Math.max(...years)]
}

/** Podstawy składek społecznych przedsiębiorcy na rok (60% prognozowanego przeciętnego, 30% minimalnego). */
const ZUS_BASES: Record<number, { bigBase: number; prefBase: number }> = {
  2026: { bigBase: 5652, prefBase: 1441.8 },
  2027: { bigBase: 6019.8, prefBase: 1485 },
}

/** Parametry ZUS przedsiębiorcy za miesiąc rozliczenia (styczeń: minimum zdrowotnej z poprzedniego roku składkowego). */
export function zusParams(year: number, month?: number): ZusParams & { exact: boolean } {
  const years = Object.keys(ZUS_BASES)
    .map(Number)
    .sort((a, b) => a - b)
  const by = ZUS_BASES[year] ? year : (years.filter(y => y <= year).pop() ?? years[0])
  const p = pitParams(year)
  const h = month ? healthMinForMonth(p, month) : { amount: p.healthMin }
  return {
    minWage: p.minWage,
    sicknessCap: voluntarySicknessCap(year),
    ...ZUS_BASES[by],
    rates: { ...ZUS_RATES },
    healthMin: h.amount,
    ...(() => {
      const hr = healthRyczaltAmounts(p, { simulate: true })
      if (!hr.amounts) throw new Error(`Brak kwot składki zdrowotnej na ryczałcie na ${year} r.`)
      return { healthRyczalt: { ...hr.amounts }, healthRyczaltSimulated: hr.simulated }
    })(),
    exact: by === year && pitParamsExact(year),
  }
}

/** Parametry 2026 od lutego (zgodność wsteczna – nowe miejsca używają zusParams(rok, miesiąc)). */
export const ZUS_PARAMS_2026: ZusParams = (({ exact: _e, ...rest }) => rest)(zusParams(2026))

export interface ZusInput {
  variant: ZusVariant
  sickness: boolean
  /** własna podstawa (np. mały ZUS plus); puste = podstawa wariantu */
  baseOverride?: number | null
  accidentRate?: number | null
}

export interface ZusResult {
  base: number
  emerytalna: number
  rentowa: number
  chorobowa: number
  wypadkowa: number
  fp: number
  social: number
}

export function socialZus(input: ZusInput, p: ZusParams = ZUS_PARAMS_2026): ZusResult {
  if (input.variant === 'brak' || input.variant === 'ulga_na_start') {
    return { base: 0, emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0, fp: 0, social: 0 }
  }
  const base =
    input.baseOverride && input.baseOverride > 0
      ? input.baseOverride
      : input.variant === 'duzy'
        ? p.bigBase
        : p.prefBase
  const accident = input.accidentRate && input.accidentRate > 0 ? input.accidentRate / 100 : p.rates.wypadkowa
  const emerytalna = round2(base * p.rates.emerytalna)
  const rentowa = round2(base * p.rates.rentowa)
  const chorobowa = input.sickness ? round2(Math.min(base, p.sicknessCap) * p.rates.chorobowa) : 0
  const wypadkowa = round2(base * accident)
  // Fundusz Pracy tylko przy podstawie co najmniej równej minimalnemu wynagrodzeniu
  const fp = base >= p.minWage ? round2(base * p.rates.fp) : 0
  return {
    base,
    emerytalna,
    rentowa,
    chorobowa,
    wypadkowa,
    fp,
    social: round2(emerytalna + rentowa + chorobowa + wypadkowa + fp),
  }
}

/**
 * Składka zdrowotna za miesiąc.
 * skala 9% dochodu, liniowy 4,9% dochodu (oba co najmniej minimum), ryczałt wg przychodu od początku roku.
 * Dochód pomniejszamy o zapłacone składki społeczne.
 */
export function healthContribution(
  taxForm: string | null | undefined,
  income: number,
  socialPaid: number,
  yearRevenue: number,
  p: ZusParams = ZUS_PARAMS_2026,
): { amount: number; note: string } {
  const base = Math.max(0, income - socialPaid)
  switch (taxForm) {
    case 'liniowy':
      return { amount: round2(Math.max(p.healthMin, base * 0.049)), note: '4,9% dochodu, nie mniej niż minimum' }
    case 'ryczalt': {
      const r = p.healthRyczalt
      const amount = yearRevenue > 300_000 ? r.above300k : yearRevenue > 60_000 ? r.upTo300k : r.upTo60k
      return {
        amount,
        note:
          `Ryczałt, przychód od początku roku ${Math.round(yearRevenue).toLocaleString(APP_LOCALE)} zł` +
          (p.healthRyczaltSimulated ? ' – SYMULACJA: brak komunikatu GUS o wynagrodzeniu, kwota nieoficjalna' : ''),
      }
    }
    case 'cit_19':
    case 'cit_9':
    case 'estonski_cit':
      return { amount: 0, note: 'Spółka: składkę zdrowotną płacą wspólnicy/pracownicy' }
    default:
      return { amount: round2(Math.max(p.healthMin, base * 0.09)), note: '9% dochodu, nie mniej niż minimum' }
  }
}

/**
 * Terminy płatności za miesiąc rozliczeniowy: ZUS do 15. (płatnicy z osobowością prawną) albo 20., PIT/CIT do 20.,
 * VAT do 25. następnego miesiąca; termin w sobotę lub dzień wolny → następny dzień roboczy (art. 12 § 5 Ordynacji
 * podatkowej) – tak samo jak w Kalendarzu terminów (lib/tax/deadlines.ts).
 */
export function dueDates(month: string, legalForm?: string | null) {
  return {
    zus: taxDueDate('ZUS', month, legalForm),
    pit: taxDueDate('PIT', month),
    vat: taxDueDate('VAT', month),
  }
}
