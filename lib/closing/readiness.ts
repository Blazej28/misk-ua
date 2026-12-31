/**
 * Gotowość zamknięcia miesiąca klienta (Tablica statusów): te same kroki co w Rozliczeniu miesiąca
 * (`closingSteps`), zebrane w procent i listę tego, co blokuje zamknięcie.
 */
import { stepsProgress, type ClosingStep, type StepState } from './steps-core'

export interface Readiness {
  done: number
  total: number
  percent: number
  /** Kroki niezrobione, zrobione częściowo, zablokowane i te, których nie udało się sprawdzić (kolejność zamykania) */
  blockers: { key: ClosingStep['key']; label: string; detail: string; state: StepState }[]
  closed: boolean
}

export function readinessOf(steps: ClosingStep[]): Readiness {
  const { done, total } = stepsProgress(steps)
  return {
    done,
    total,
    percent: total ? Math.round((done / total) * 100) : 100,
    blockers: steps
      .filter(s => s.state !== 'done' && s.state !== 'na')
      .map(s => ({ key: s.key, label: s.label, detail: s.detail, state: s.state })),
    closed: steps.some(s => s.key === 'close' && s.state === 'done'),
  }
}

/** Uruchamia zadania po kilka naraz (żeby 100 klientów nie wysłało 1000 zapytań jednocześnie). */
export async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}
