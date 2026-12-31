/**
 * Odsetki za opóźnienie. UA: 3% rocznie i straty inflacyjne (ст. 625 ЦКУ); ryczałtowej rekompensaty
 * w euro, jak w PL (dyrektywa UE), w Ukrainie nie ma.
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
