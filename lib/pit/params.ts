import { round2 } from '@/lib/utils'

/**
 * Parametry podatku dochodowego od osób fizycznych i składek przedsiębiorcy na dany rok.
 * Jedno miejsce do aktualizacji co roku. Gdy brak roku, bierzemy najbliższy wcześniejszy.
 *
 * 2026:
 * - skala: 12% do 120 000 zł, 32% nadwyżki; kwota zmniejszająca podatek 3600 zł,
 * - liniowy 19%; limit odliczenia składki zdrowotnej 14 100 zł,
 * - ryczałt: 50% zapłaconej składki zdrowotnej odliczane od przychodu,
 * - składka zdrowotna skala 9%, liniowy 4,9%; minimum liczone w roku składkowym (luty–styczeń):
 *   od lutego 2026 podstawa = 100% minimalnego wynagrodzenia z 1.02.2026 (4806 zł) → 432,54 zł;
 *   styczeń 2026 należy jeszcze do roku składkowego 2.2025–1.2026 z podstawą 75% × 4666 zł = 3499,50 zł → 314,96 zł
 *   (75% było tylko przepisem przejściowym: art. 4 ustawy z 6.12.2024 r., Dz.U. 2024 poz. 1915),
 * - ryczałt: zdrowotna 498,35 / 830,58 / 1495,04 zł (progi przychodu 60 000 i 300 000 zł).
 *
 * 2027 (źródła sprawdzone 16.12.2026 na eli.gov.pl):
 * - minimalne wynagrodzenie 4950 zł – rozporządzenie RM z 14.09.2026 r., Dz.U. 2026 poz. 1213,
 * - limit odliczenia składki zdrowotnej (liniowy) 15 100 zł – obwieszczenie MFiG z 16.11.2026 r., M.P. 2026 poz. 1163,
 * - zdrowotna minimum: styczeń 2027 = 432,54 zł (rok składkowy 2026), od lutego 9% × 4950 zł = 445,50 zł,
 * - ryczałt: kwoty zależą od przeciętnego wynagrodzenia z IV kw. 2026 (komunikat Prezesa GUS w styczniu 2027) –
 *   do czasu ogłoszenia `healthRyczaltWage` i `healthRyczalt` są null (bez zera i bez kwot 2026 jako oficjalnych);
 *   obliczenia pokazują wyraźnie oznaczoną symulację (`healthRyczaltAmounts`), a pliku KEDU i kwoty ZUS dla klienta
 *   nie da się utworzyć (reguła ZDROW-RYCZ-2027 w lib/legal/rules.ts). Po komunikacie GUS wystarczy wpisać
 *   `healthRyczaltWage` – kwoty policzą się same (art. 81 ust. 2f ustawy o świadczeniach).
 */

export interface HealthRyczaltAmounts {
  upTo60k: number
  upTo300k: number
  above300k: number
}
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
  /** minimalna składka zdrowotna (skala, liniowy) od lutego do grudnia – rok składkowy zaczyna się 1 lutego */
  healthMin: number
  /** minimalna podstawa zdrowotnej od lutego do grudnia */
  healthMinBase: number
  /** minimum za styczeń (poprzedni rok składkowy); brak = jak healthMin */
  healthMinJan?: number
  healthMinBaseJan?: number
  /** składka zdrowotna na ryczałcie (progi 60 000 / 300 000 zł); null = wynagrodzenie GUS jeszcze nieogłoszone */
  healthRyczalt: HealthRyczaltAmounts | null
  /** przeciętne wynagrodzenie w sektorze przedsiębiorstw w IV kw. poprzedniego roku (komunikat Prezesa GUS); null = brak */
  healthRyczaltWage: number | null
  minWage: number
  /** pola, których nie ogłoszono jeszcze na ten rok (przyjęte z poprzedniego roku) – do sprawdzenia */
  pending?: string[]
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
    healthMinBase: 3499.5,
    healthRyczalt: { upTo60k: 461.66, upTo300k: 769.43, above300k: 1384.97 },
    healthRyczaltWage: 8549.18,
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
    healthMin: 432.54,
    healthMinBase: 4806,
    healthMinJan: 314.96,
    healthMinBaseJan: 3499.5,
    healthRyczalt: { upTo60k: 498.35, upTo300k: 830.58, above300k: 1495.04 },
    healthRyczaltWage: 9228.64,
    minWage: 4806,
  },
  2027: {
    year: 2027,
    scaleThreshold: 120_000,
    scaleLow: 0.12,
    scaleHigh: 0.32,
    taxReducingAmount: 3600,
    linearRate: 0.19,
    linearHealthLimit: 15_100,
    ryczaltHealthDeductShare: 0.5,
    healthScaleRate: 0.09,
    healthLinearRate: 0.049,
    healthMin: 445.5,
    healthMinBase: 4950,
    healthMinJan: 432.54,
    healthMinBaseJan: 4806,
    // komunikat Prezesa GUS o przeciętnym wynagrodzeniu w IV kw. 2026 r. – styczeń 2027; do tego czasu NULL
    healthRyczalt: null,
    healthRyczaltWage: null,
    minWage: 4950,
    pending: ['healthRyczalt'],
  },
}

export function pitParams(year: number): PitParams {
  if (PARAMS[year]) return PARAMS[year]
  const years = Object.keys(PARAMS)
    .map(Number)
    .sort((a, b) => a - b)
  const prev = years.filter(y => y <= year).pop() ?? years[0]
  return { ...PARAMS[prev], year, pending: ['rok'] }
}

/** Czy parametry roku są wpisane wprost (a nie przepisane z innego roku). */
export function pitParamsExact(year: number): boolean {
  return !!PARAMS[year]
}

/** Minimalna składka zdrowotna i jej podstawa za miesiąc (1–12): styczeń należy do poprzedniego roku składkowego. */
export function healthMinForMonth(p: PitParams, month: number): { amount: number; base: number } {
  if (month === 1 && p.healthMinJan !== undefined)
    return { amount: p.healthMinJan, base: p.healthMinBaseJan ?? p.healthMinBase }
  return { amount: p.healthMin, base: p.healthMinBase }
}

/** Parametry z minimum zdrowotnej właściwym dla miesiąca (do obliczeń miesięcznych). */
export function pitParamsForMonth(year: number, month: number): PitParams {
  const p = pitParams(year)
  const h = healthMinForMonth(p, month)
  return { ...p, healthMin: h.amount, healthMinBase: h.base }
}

/** Stawki ryczałtu od przychodów ewidencjonowanych (art. 12 ustawy o zryczałtowanym podatku). */
export const RYCZALT_RATES = [17, 15, 14, 12.5, 12, 10, 8.5, 5.5, 3, 2] as const

/** Kwoty składki zdrowotnej na ryczałcie z przeciętnego wynagrodzenia (art. 81 ust. 2f: 60% / 100% / 180%, stawka 9%). */
export function healthRyczaltFromWage(wage: number): HealthRyczaltAmounts {
  const c = (share: number) => round2(round2(wage * share) * 0.09)
  return { upTo60k: c(0.6), upTo300k: c(1), above300k: c(1.8) }
}

/** Parametry roku po ogłoszeniu wynagrodzenia GUS – kwoty ryczałtu liczą się z niego, pole znika z `pending`. */
export function withHealthRyczaltWage(p: PitParams, wage: number): PitParams {
  const pending = (p.pending ?? []).filter(x => x !== 'healthRyczalt')
  return {
    ...p,
    healthRyczaltWage: wage,
    healthRyczalt: healthRyczaltFromWage(wage),
    ...(pending.length ? { pending } : { pending: undefined }),
  }
}

export interface HealthRyczaltResult {
  /** kwoty do obliczeń: oficjalne albo – gdy brak i dozwolona symulacja – symulacja */
  amounts: HealthRyczaltAmounts | null
  /** true = kwoty nie są oficjalne (symulacja); dokumentów z nich nie wolno finalizować ani wysyłać */
  simulated: boolean
  note: string | null
}

/**
 * Kwoty składki zdrowotnej na ryczałcie na rok parametrów.
 * Brak wynagrodzenia GUS: bez symulacji `amounts` = null; z `simulate` – kwoty z ostatniego ogłoszonego roku,
 * oznaczone jako symulacja (nigdy zero i nigdy jako kwoty oficjalne).
 */
export function healthRyczaltAmounts(p: PitParams, opts: { simulate?: boolean } = {}): HealthRyczaltResult {
  if (p.healthRyczalt && !p.pending?.includes('healthRyczalt') && !p.pending?.includes('rok'))
    return { amounts: p.healthRyczalt, simulated: false, note: null }
  const missing = `Składka zdrowotna na ryczałcie ${p.year}: brak komunikatu Prezesa GUS o przeciętnym wynagrodzeniu w IV kw. ${p.year - 1} r.`
  if (!opts.simulate) return { amounts: null, simulated: false, note: missing }
  const prev = Object.keys(PARAMS)
    .map(Number)
    .filter(y => y < p.year && PARAMS[y].healthRyczalt)
    .sort((a, b) => b - a)[0]
  if (prev === undefined) return { amounts: null, simulated: false, note: missing }
  return {
    amounts: PARAMS[prev].healthRyczalt,
    simulated: true,
    note: `${missing} SYMULACJA na kwotach z ${prev} r. – nie są to kwoty na ${p.year} r.; pliku KEDU i kwoty ZUS dla klienta nie da się utworzyć do czasu publikacji.`,
  }
}
