/**
 * Parametry płacowe na rok (stawki ZUS, PIT, limity) – wartości domyślne z przepisów
 * i możliwość nadpisania przez administratora (tabela legal_params, kind = 'payroll').
 * Gdy nie ma roku, bierzemy najbliższy wcześniejszy i oznaczamy to jako „do sprawdzenia”.
 */
export interface PayrollParams {
  year: number
  minWage: number
  annualCap: number
  taxThreshold: number
  youthLimit: number
  costs: { standard: number; elevated: number }
  monthlyReduction: number
  flatLimit: number
  rates: {
    pension: number
    disabilityEmployee: number
    disabilityEmployer: number
    sickness: number
    fp: number
    fgsp: number
    health: number
    taxLow: number
    taxHigh: number
    ppkEmployee: number
    ppkEmployer: number
    accidentDefault: number
  }
}

const RATES_2025_2026: PayrollParams['rates'] = {
  pension: 9.76,
  disabilityEmployee: 1.5,
  disabilityEmployer: 6.5,
  sickness: 2.45,
  fp: 2.45,
  fgsp: 0.1,
  health: 9,
  taxLow: 12,
  taxHigh: 32,
  ppkEmployee: 2,
  ppkEmployer: 1.5,
  accidentDefault: 1.67,
}

export const PAYROLL_DEFAULTS: Record<number, PayrollParams> = {
  2025: {
    year: 2025,
    minWage: 4666,
    annualCap: 260_190,
    taxThreshold: 120_000,
    youthLimit: 85_528,
    costs: { standard: 250, elevated: 300 },
    monthlyReduction: 300,
    flatLimit: 200,
    rates: { ...RATES_2025_2026 },
  },
  2026: {
    year: 2026,
    minWage: 4806,
    annualCap: 282_600,
    taxThreshold: 120_000,
    youthLimit: 85_528,
    costs: { standard: 250, elevated: 300 },
    monthlyReduction: 300,
    flatLimit: 200,
    rates: { ...RATES_2025_2026 },
  },
  // 2027: minimalne wynagrodzenie 4950 zł (rozporządzenie RM), 30-krotność 300 990 zł (obwieszczenie MRPiPS);
  // stawki ZUS i PIT bez zmian
  2027: {
    year: 2027,
    minWage: 4950,
    annualCap: 300_990,
    taxThreshold: 120_000,
    youthLimit: 85_528,
    costs: { standard: 250, elevated: 300 },
    monthlyReduction: 300,
    flatLimit: 200,
    rates: { ...RATES_2025_2026 },
  },
}

/** Pola do edycji w Ustawieniach wynagrodzeń: ścieżka, etykieta, jednostka. */
export const PAYROLL_FIELDS: { path: string; label: string; unit: 'zł' | '%'; group: string }[] = [
  { path: 'minWage', label: 'Minimalne wynagrodzenie', unit: 'zł', group: 'Kwoty' },
  {
    path: 'annualCap',
    label: 'Roczny limit podstawy emerytalnej i rentowej (30-krotność)',
    unit: 'zł',
    group: 'Kwoty',
  },
  { path: 'taxThreshold', label: 'Próg podatkowy (roczna podstawa)', unit: 'zł', group: 'Kwoty' },
  { path: 'youthLimit', label: 'Limit ulgi dla młodych (rocznie)', unit: 'zł', group: 'Kwoty' },
  { path: 'costs.standard', label: 'Koszty uzyskania przychodu (miesięcznie)', unit: 'zł', group: 'Kwoty' },
  { path: 'costs.elevated', label: 'Podwyższone koszty (dojazd)', unit: 'zł', group: 'Kwoty' },
  { path: 'monthlyReduction', label: 'Kwota zmniejszająca podatek (PIT-2, miesięcznie)', unit: 'zł', group: 'Kwoty' },
  { path: 'flatLimit', label: 'Umowy cywilne z podatkiem zryczałtowanym do', unit: 'zł', group: 'Kwoty' },
  { path: 'rates.pension', label: 'Emerytalna (pracownik i pracodawca, każdy)', unit: '%', group: 'Stawki' },
  { path: 'rates.disabilityEmployee', label: 'Rentowa pracownik', unit: '%', group: 'Stawki' },
  { path: 'rates.disabilityEmployer', label: 'Rentowa pracodawca', unit: '%', group: 'Stawki' },
  { path: 'rates.sickness', label: 'Chorobowa pracownik', unit: '%', group: 'Stawki' },
  { path: 'rates.accidentDefault', label: 'Wypadkowa (domyślna, firma może mieć własną)', unit: '%', group: 'Stawki' },
  { path: 'rates.fp', label: 'Fundusz Pracy (pracodawca)', unit: '%', group: 'Stawki' },
  { path: 'rates.fgsp', label: 'FGŚP (pracodawca)', unit: '%', group: 'Stawki' },
  { path: 'rates.health', label: 'Składka zdrowotna', unit: '%', group: 'Stawki' },
  { path: 'rates.taxLow', label: 'PIT – pierwszy próg', unit: '%', group: 'Stawki' },
  { path: 'rates.taxHigh', label: 'PIT – drugi próg', unit: '%', group: 'Stawki' },
  { path: 'rates.ppkEmployee', label: 'PPK pracownik', unit: '%', group: 'Stawki' },
  { path: 'rates.ppkEmployer', label: 'PPK pracodawca', unit: '%', group: 'Stawki' },
]

export function getPath(p: PayrollParams, path: string): number {
  return path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], p) as number
}

function setPath(p: PayrollParams, path: string, v: number) {
  const keys = path.split('.')
  let o = p as unknown as Record<string, unknown>
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>
  o[keys[keys.length - 1]] = v
}

/** Domyślne parametry roku (z najbliższego wcześniejszego, gdy brak) i informacja, czy są wprost na ten rok. */
export function defaultPayrollParams(year: number): { params: PayrollParams; exact: boolean } {
  const years = Object.keys(PAYROLL_DEFAULTS)
    .map(Number)
    .sort((a, b) => a - b)
  const y = PAYROLL_DEFAULTS[year] ? year : (years.filter(x => x <= year).pop() ?? years[0])
  const src = PAYROLL_DEFAULTS[y]
  return { params: { ...src, year, costs: { ...src.costs }, rates: { ...src.rates } }, exact: y === year }
}

/** Nakłada zapisane zmiany (tylko znane pola, liczby nieujemne). */
export function mergePayrollParams(base: PayrollParams, override: unknown): PayrollParams {
  const out: PayrollParams = { ...base, costs: { ...base.costs }, rates: { ...base.rates } }
  const src = override && typeof override === 'object' ? (override as Record<string, unknown>) : {}
  for (const f of PAYROLL_FIELDS) {
    const v = Number(src[f.path])
    if (f.path in src && Number.isFinite(v) && v >= 0 && v < 10_000_000) setPath(out, f.path, v)
  }
  return out
}

/** Zmiany względem wartości domyślnych (do zapisu w bazie). */
export function diffPayrollParams(base: PayrollParams, edited: Record<string, unknown>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const f of PAYROLL_FIELDS) {
    const v = Number(edited[f.path])
    if (f.path in edited && Number.isFinite(v) && v >= 0 && v !== getPath(base, f.path)) out[f.path] = v
  }
  return out
}
