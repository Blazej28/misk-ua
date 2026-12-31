import { shiftMonth } from '@/lib/months'
import { nextWorkingDay } from '@/lib/tax/deadlines'
import { zusDueDay } from '@/lib/zus/status'

/**
 * Jedno źródło terminu zapłaty podatków i składek (audyt 22.12.2026 UX-06). Ten sam termin widać w Rozliczeniu
 * miesiąca, Zobowiązaniach podatkowych, Składkach i podatkach klientów, na Panelu klienta, w „Dziś” i w kalendarzu.
 *
 * Reguła: dzień następnego miesiąca (ZUS 15. albo 20. wg formy prawnej, PIT / CIT / PIT-4 20., VAT 25., PPK 15.),
 * a gdy wypada w sobotę lub dzień wolny – następny dzień roboczy (art. 12 § 5 Ordynacji podatkowej).
 * Inny termin wpisany przez księgową zostaje, ale zapisany dzień wolny też przechodzi na dzień roboczy.
 */
const DUE_DAY: Record<string, number> = {
  ZUS: 20,
  ZUS_SPOLKA: 20,
  PIT4: 20,
  PPK: 15,
  VAT: 25,
  PIT: 20,
  CIT: 20,
  FEE: 10,
  OTHER: 20,
}

/** Pozycje bez terminu ustawowego (opłata biura, inne) – termin zostaje w wybranym dniu. */
const NON_STATUTORY = new Set(['FEE', 'OTHER'])
const statutory = (taxType: string | null | undefined) => !!taxType && !NON_STATUTORY.has(taxType)

/** Dzień miesiąca, do którego płaci się daną pozycję (ZUS osób prawnych do 15.). */
export function dueDayOf(taxType: string, legalForm?: string | null): number {
  if (taxType === 'ZUS') return zusDueDay(legalForm)
  return DUE_DAY[taxType] ?? 20
}

/**
 * Termin pozycji za okres RRRR-MM: `day` w następnym miesiącu (31 w lutym = ostatni dzień lutego),
 * dla podatków i składek przesunięty na dzień roboczy.
 */
export function dueDateFor(period: string, day: number, taxType?: string | null): string {
  const next = shiftMonth(period, 1)
  const [y, m] = next.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const nominal = `${next}-${String(Math.min(Math.max(1, day), last)).padStart(2, '0')}`
  return statutory(taxType) ? nextWorkingDay(nominal) : nominal
}

/** Termin ustawowy pozycji za okres, wg formy prawnej firmy. */
export const taxDueDate = (taxType: string, period: string, legalForm?: string | null): string =>
  dueDateFor(period, dueDayOf(taxType, legalForm), taxType)

/** Zapisany termin tak, jak go pokazujemy: podatek lub składka z terminem w dzień wolny → następny dzień roboczy. */
export function effectiveDueDate<T extends string | null | undefined>(taxType: string | null | undefined, date: T): T {
  if (!date || !statutory(taxType)) return date
  const d = date.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) ? (nextWorkingDay(d) as T) : date
}

/** Wiersze tax_obligations z terminem jak wyżej (przy każdym odczycie na ekran). */
export const withEffectiveDue = <R extends { tax_type?: string | null; due_date?: string | null }>(
  rows: readonly R[] | null | undefined,
): R[] => (rows ?? []).map(r => ({ ...r, due_date: effectiveDueDate(r.tax_type, r.due_date) }))
