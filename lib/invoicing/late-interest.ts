/**
 * Odsetki za opóźnienie i rekompensata za koszty odzyskiwania należności
 * (ustawa o przeciwdziałaniu nadmiernym opóźnieniom w transakcjach handlowych, art. 7 i 10).
 * Bez importów serwerowych.
 */

import { round2 } from '@/lib/utils'

export function daysLate(dueDate: string, onDate: string): number {
  const a = Date.UTC(+dueDate.slice(0, 4), +dueDate.slice(5, 7) - 1, +dueDate.slice(8, 10))
  const b = Date.UTC(+onDate.slice(0, 4), +onDate.slice(5, 7) - 1, +onDate.slice(8, 10))
  return Math.max(0, Math.round((b - a) / 86400000))
}

/** Odsetki proste: kwota × stopa roczna × dni / 365. */
export function lateInterest(amount: number, annualRatePct: number, days: number): number {
  if (!(amount > 0) || !(annualRatePct > 0) || !(days > 0)) return 0
  return round2((amount * annualRatePct * days) / 36500)
}

/**
 * Rekompensata w EUR wg wartości świadczenia w PLN (art. 10 ust. 1): 40 EUR – nie wyższa niż 5000 zł,
 * 70 EUR – wyższa niż 5000 zł i niższa niż 50 000 zł, 100 EUR – równa lub wyższa niż 50 000 zł.
 */
export function compensationEur(grossPln: number): 40 | 70 | 100 {
  if (grossPln <= 5000) return 40
  if (grossPln < 50000) return 70
  return 100
}

/**
 * Data do kursu rekompensaty: średni kurs NBP z ostatniego dnia roboczego miesiąca
 * poprzedzającego miesiąc, w którym świadczenie stało się wymagalne. Zwraca 1. dzień
 * miesiąca terminu — kurs „z dnia roboczego przed tą datą” to właśnie ten kurs.
 */
export function compensationRateDate(dueDate: string): string {
  return `${dueDate.slice(0, 7)}-01`
}
