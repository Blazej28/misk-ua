/**
 * Rachunek do umowy zlecenia – wyliczenie identyczne z programem kadrowym, z którego pochodzą
 * dotychczasowe rachunki (sprawdzone na 19 rachunkach za 10.2026):
 *  - składki pobierane od zleceniobiorcy: emerytalna 9,76% + rentowa 1,5% (+ chorobowa 2,45%, gdy dobrowolna),
 *  - zdrowotna 9% od (brutto − składki), nieodliczana od podatku,
 *  - koszty uzyskania 20% od (brutto − składki), podstawa zaokrąglona do pełnych złotych,
 *  - podatek 12%, ulga (PIT-2) do 300 zł miesięcznie, zaliczka zaokrąglona do pełnych złotych,
 *  - osoba przed 26. urodzinami (w dniu wypłaty): ulga dla młodych, bez podatku i kosztów,
 *  - student / uczeń do 26 lat: bez składek ZUS i zdrowotnej.
 */

import { APP_TIME_ZONE } from '@/lib/country'

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100
const r0 = (v: number) => Math.round(v + Number.EPSILON)

export const ZUS_RATES = { pension: 0.0976, disability: 0.015, sickness: 0.0245 }
export const HEALTH_RATE = 0.09
export const COST_RATE = 0.2
export const PIT_RATE = 0.12
export const PIT2_MONTHLY = 300
export const MIN_HOURLY_RATE_2026 = 31.4

/**
 * Minimalna stawka godzinowa (umowy zlecenia, usługi) wg roku – podpowiedź przy nowej osobie na liście obecności.
 * 2027: 32,30 zł (rozporządzenie RM o minimalnym wynagrodzeniu 4950 zł) – DO POTWIERDZENIA przez księgowego
 * (audyt architektury 20.12.2026, AR5-N07). Rok bez kwoty = ostatnia znana.
 */
export const MIN_HOURLY_RATE: Record<number, number> = { 2026: MIN_HOURLY_RATE_2026, 2027: 32.3 }

export function minHourlyRate(date: Date = new Date()): number {
  const year = Number(date.toLocaleDateString('en-CA', { timeZone: APP_TIME_ZONE }).slice(0, 4))
  const known = Object.keys(MIN_HOURLY_RATE)
    .map(Number)
    .filter(y => y <= year)
    .sort((a, b) => b - a)
  return known.length ? MIN_HOURLY_RATE[known[0]] : MIN_HOURLY_RATE_2026
}

export interface BillInput {
  hours: number
  rate: number
  birthDate?: string | null
  payDate: string
  pit2?: boolean
  sickness?: boolean
  student?: boolean
}

export interface BillResult {
  gross: number
  zus: number
  costs: number
  ppkEmployer: number
  taxBase: number
  tax: number
  healthDeductible: number
  relief: number
  advance: number
  net: number
  health: number
  ppkEmployee: number
  allowances: number
  deductions: number
  toPay: number
  under26: boolean
}

/** Czy w dniu `onDate` osoba nie skończyła jeszcze 26 lat. */
export function isUnder26(birthDate: string | null | undefined, onDate: string) {
  if (!birthDate || !/^\d{4}-\d{2}-\d{2}/.test(birthDate)) return false
  const [y, m, d] = birthDate.slice(0, 10).split('-').map(Number)
  const b26 = `${y + 26}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return onDate < b26
}

export function computeBill(input: BillInput): BillResult {
  const gross = r2((Number(input.hours) || 0) * (Number(input.rate) || 0))
  const under26 = isUnder26(input.birthDate, input.payDate)
  const studentExempt = !!input.student && under26
  const zus = studentExempt
    ? 0
    : r2(
        r2(gross * ZUS_RATES.pension) +
          r2(gross * ZUS_RATES.disability) +
          (input.sickness ? r2(gross * ZUS_RATES.sickness) : 0),
      )
  const health = studentExempt ? 0 : r2((gross - zus) * HEALTH_RATE)

  let costs = 0
  let taxBase = 0
  let tax = 0
  let relief = 0
  let advance = 0
  if (!under26) {
    costs = r2((gross - zus) * COST_RATE)
    taxBase = Math.max(0, r0(gross - zus - costs))
    tax = r2(taxBase * PIT_RATE)
    relief = input.pit2 === false ? 0 : Math.min(PIT2_MONTHLY, tax)
    advance = Math.max(0, r0(tax - relief))
  }
  const net = r2(gross - zus - health - advance)
  return {
    gross,
    zus,
    costs,
    ppkEmployer: 0,
    taxBase,
    tax,
    healthDeductible: 0,
    relief,
    advance,
    net,
    health,
    ppkEmployee: 0,
    allowances: 0,
    deductions: 0,
    toPay: net,
    under26,
  }
}

/** 2028.53 → „2 028,53” (spacja co trzy cyfry, jak na rachunkach). */
export function fmtMoney(v: number) {
  const neg = v < 0
  const [int, dec] = Math.abs(r2(v)).toFixed(2).split('.')
  return `${neg ? '-' : ''}${int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${dec}`
}

/** Do tej kwoty (włącznie) umowa o dzieło z osobą, która nie jest pracownikiem płatnika, płaci ryczałt 12% od całości. */
export const TASK_ORDER_FLAT_LIMIT = 200

/**
 * Rachunek do umowy o dzieło (z osobą, która nie jest pracownikiem zamawiającego):
 *  - bez składek ZUS i zdrowotnej,
 *  - do 200 zł brutto: zryczałtowany podatek 12% od całej kwoty, bez kosztów i ulgi,
 *  - powyżej: koszty 20%, podstawa zaokrąglona do pełnych złotych, podatek 12%,
 *    ulga z PIT-2 do 300 zł, zaliczka zaokrąglona do pełnych złotych,
 *  - ulga dla młodych (do 26 lat) nie obejmuje umowy o dzieło.
 */
export function computeTaskOrderBill(input: { amount: number; pit2?: boolean }): BillResult {
  const gross = r2(Number(input.amount) || 0)
  let costs = 0
  let taxBase = 0
  let tax = 0
  let relief = 0
  let advance = 0
  if (gross > 0 && gross <= TASK_ORDER_FLAT_LIMIT) {
    taxBase = r0(gross)
    tax = r2(taxBase * PIT_RATE)
    advance = r0(tax)
  } else if (gross > 0) {
    costs = r2(gross * COST_RATE)
    taxBase = Math.max(0, r0(gross - costs))
    tax = r2(taxBase * PIT_RATE)
    relief = input.pit2 === false ? 0 : Math.min(PIT2_MONTHLY, tax)
    advance = Math.max(0, r0(tax - relief))
  }
  const net = r2(gross - advance)
  return {
    gross,
    zus: 0,
    costs,
    ppkEmployer: 0,
    taxBase,
    tax,
    healthDeductible: 0,
    relief,
    advance,
    net,
    health: 0,
    ppkEmployee: 0,
    allowances: 0,
    deductions: 0,
    toPay: net,
    under26: false,
  }
}
