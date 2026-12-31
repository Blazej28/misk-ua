// „Dziś” w nowym układzie: sprawy do decyzji. Lista i liczniki są te same co „Do zrobienia dziś” (lib/client/today.ts),
// tu dochodzi termin, kwota, dowód (których faktur lub pism dotyczy) i nazwa działania.
import { buildTodayItems, type TodayInput, type TodayItem } from './today'

export type DecisionDetail = {
  /** Najbliższy albo najstarszy termin, RRRR-MM-DD */
  due?: string | null
  /** Kwota w PLN; null = nie da się policzyć */
  amount?: number | null
  /** Czego dotyczy, np. „FV/12, Hurtownia Alfa i jeszcze 3” */
  evidence?: string
}
export type Decision = TodayItem & DecisionDetail & { action: string }

const ACTION: Record<TodayItem['key'], string> = {
  taxes: 'Zobacz i zapłać',
  'taxes-soon': 'Zobacz i zapłać',
  purchases: 'Otwórz faktury',
  docs: 'Dodaj dokumenty',
  statements: 'Wgraj wyciągi',
  ksef: 'Odpowiedz',
  receivables: 'Przypomnij o zapłacie',
  cash: 'Zobacz rachunki',
}

export const TOP_DECISIONS = 3

export function buildDecisions(
  input: TodayInput,
  details: Partial<Record<TodayItem['key'], DecisionDetail>>,
  today: string,
): Decision[] {
  return buildTodayItems(input, today).map(i => ({ ...i, evidence: i.hint, ...details[i.key], action: ACTION[i.key] }))
}

/** „FV/1, Alfa i jeszcze 2” – pierwszy dokument z nazwą, reszta jako liczba. */
export function evidenceOf(parts: (string | null | undefined)[], total: number): string | undefined {
  const first = parts.filter(Boolean).join(', ')
  if (!first) return undefined
  return total > 1 ? `${first} i jeszcze ${total - 1}` : first
}
