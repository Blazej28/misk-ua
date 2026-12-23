/**
 * Składki ZUS właściciela firmy (przedsiębiorcy) i składka zdrowotna — kwoty miesięczne.
 * Parametry na 2026 r.: minimalne wynagrodzenie 4806 zł, prognozowane przeciętne wynagrodzenie 9420 zł
 * (podstawa „dużego” ZUS 60% = 5652 zł), preferencyjna podstawa 30% minimalnego = 1441,80 zł,
 * zdrowotna min. 9% × 75% minimalnego wynagrodzenia (3604,50 zł) = 324,41 zł (zasada od 2025 r.), ryczałt: 498,35 / 830,58 / 1495,04 zł.
 * Księgowa może nadpisać podstawę i kwoty na ekranie Rozliczenie miesiąca.
 */

export type ZusVariant = 'duzy' | 'preferencyjny' | 'ulga_na_start' | 'brak'

export const ZUS_VARIANT_LABELS: Record<ZusVariant, string> = {
  duzy: 'Pełny ZUS',
  preferencyjny: 'Preferencyjny (pierwsze 24 miesiące)',
  ulga_na_start: 'Ulga na start (tylko zdrowotna)',
  brak: 'Bez składek społecznych (np. etat, emeryt)',
}

export const ZUS_PARAMS_2026 = {
  minWage: 4806,
  bigBase: 5652,
  prefBase: 1441.8,
  rates: { emerytalna: 0.1952, rentowa: 0.08, chorobowa: 0.0245, wypadkowa: 0.0167, fp: 0.0245 },
  healthMin: 324.41,
  healthRyczalt: { upTo60k: 498.35, upTo300k: 830.58, above300k: 1495.04 },
}

const round2 = (n: number) => Math.round(n * 100) / 100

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

export function socialZus(input: ZusInput, p = ZUS_PARAMS_2026): ZusResult {
  if (input.variant === 'brak' || input.variant === 'ulga_na_start') {
    return { base: 0, emerytalna: 0, rentowa: 0, chorobowa: 0, wypadkowa: 0, fp: 0, social: 0 }
  }
  const base = input.baseOverride && input.baseOverride > 0 ? input.baseOverride : input.variant === 'duzy' ? p.bigBase : p.prefBase
  const accident = input.accidentRate && input.accidentRate > 0 ? input.accidentRate / 100 : p.rates.wypadkowa
  const emerytalna = round2(base * p.rates.emerytalna)
  const rentowa = round2(base * p.rates.rentowa)
  const chorobowa = input.sickness ? round2(base * p.rates.chorobowa) : 0
  const wypadkowa = round2(base * accident)
  // Fundusz Pracy tylko przy podstawie co najmniej równej minimalnemu wynagrodzeniu
  const fp = base >= p.minWage ? round2(base * p.rates.fp) : 0
  return { base, emerytalna, rentowa, chorobowa, wypadkowa, fp, social: round2(emerytalna + rentowa + chorobowa + wypadkowa + fp) }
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
  p = ZUS_PARAMS_2026,
): { amount: number; note: string } {
  const base = Math.max(0, income - socialPaid)
  switch (taxForm) {
    case 'liniowy':
      return { amount: round2(Math.max(p.healthMin, base * 0.049)), note: '4,9% dochodu, nie mniej niż minimum' }
    case 'ryczalt': {
      const r = p.healthRyczalt
      const amount = yearRevenue > 300_000 ? r.above300k : yearRevenue > 60_000 ? r.upTo300k : r.upTo60k
      return { amount, note: `Ryczałt, przychód od początku roku ${Math.round(yearRevenue).toLocaleString('pl-PL')} zł` }
    }
    case 'cit_19':
    case 'cit_9':
    case 'estonski_cit':
      return { amount: 0, note: 'Spółka: składkę zdrowotną płacą wspólnicy/pracownicy' }
    default:
      return { amount: round2(Math.max(p.healthMin, base * 0.09)), note: '9% dochodu, nie mniej niż minimum' }
  }
}

/** Terminy płatności za miesiąc rozliczeniowy: ZUS i PIT/CIT do 20., VAT do 25. następnego miesiąca. */
export function dueDates(month: string) {
  const [y, m] = month.split('-').map(Number)
  const ny = m === 12 ? y + 1 : y
  const nm = m === 12 ? 1 : m + 1
  const d = (day: number) => `${ny}-${String(nm).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  // UA: ЄСВ і єдиний податок do 20., ПДВ do 30. (w lutym ostatni dzień miesiąca)
  return { zus: d(20), pit: d(20), vat: d(nm === 2 ? new Date(ny, 2, 0).getDate() : 30) }
}
