/**
 * Parametry podatku dochodowego od osób fizycznych i składek przedsiębiorcy na dany rok.
 * Jedno miejsce do aktualizacji co roku. Gdy brak roku, bierzemy najbliższy wcześniejszy.
 *
 * 2026:
 * - skala: 12% do 120 000 zł, 32% nadwyżki; kwota zmniejszająca podatek 3600 zł,
 * - liniowy 19%; limit odliczenia składki zdrowotnej 14 100 zł,
 * - ryczałt: 50% zapłaconej składki zdrowotnej odliczane od przychodu,
 * - składka zdrowotna skala 9%, liniowy 4,9%; minimum 9% × 75% minimalnego wynagrodzenia (4806 zł) = 324,41 zł,
 * - ryczałt: zdrowotna 498,35 / 830,58 / 1495,04 zł (progi przychodu 60 000 i 300 000 zł).
 */
export interface PitParams {
  year: number
  scaleThreshold: number
  scaleLow: number
  scaleHigh: number
  taxReducingAmount: number
  linearRate: number
  linearHealthLimit: number
  ryczaltHealthDeductShare: number
  healthScaleRate: number
  healthLinearRate: number
  healthMin: number
  healthRyczalt: { upTo60k: number; upTo300k: number; above300k: number }
  minWage: number
}

const PARAMS: Record<number, PitParams> = {
  2025: {
    year: 2025,
    scaleThreshold: 120_000,
    scaleLow: 0.12,
    scaleHigh: 0.32,
    taxReducingAmount: 3600,
    linearRate: 0.19,
    linearHealthLimit: 12_900,
    ryczaltHealthDeductShare: 0.5,
    healthScaleRate: 0.09,
    healthLinearRate: 0.049,
    healthMin: 314.96,
    healthRyczalt: { upTo60k: 461.66, upTo300k: 769.43, above300k: 1384.97 },
    minWage: 4666,
  },
  2026: {
    year: 2026,
    scaleThreshold: 120_000,
    scaleLow: 0.12,
    scaleHigh: 0.32,
    taxReducingAmount: 3600,
    linearRate: 0.19,
    linearHealthLimit: 14_100,
    ryczaltHealthDeductShare: 0.5,
    healthScaleRate: 0.09,
    healthLinearRate: 0.049,
    healthMin: 324.41,
    healthRyczalt: { upTo60k: 498.35, upTo300k: 830.58, above300k: 1495.04 },
    minWage: 4806,
  },
}

export function pitParams(year: number): PitParams {
  if (PARAMS[year]) return PARAMS[year]
  const years = Object.keys(PARAMS).map(Number).sort((a, b) => a - b)
  const prev = years.filter(y => y <= year).pop() ?? years[0]
  return { ...PARAMS[prev], year }
}

/** Stawki ryczałtu od przychodów ewidencjonowanych (art. 12 ustawy o zryczałtowanym podatku). */
export const RYCZALT_RATES = [17, 15, 14, 12.5, 12, 10, 8.5, 5.5, 3, 2] as const
