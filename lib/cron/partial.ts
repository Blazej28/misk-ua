import { AsyncLocalStorage } from 'node:async_hooks'
import { PARTIAL_PREFIX } from '@/lib/cron/heartbeat-core'

/**
 * Widoczne niedokończone przebiegi zadań automatycznych (audyt 360° A04).
 *
 * Zadania dzielą budżet czasu i przerywają pętlę po firmach, gdy się skończy. Dotąd nikt o tym nie wiedział: zadanie
 * miało stan OK, a reszta firm czekała. `outOfTime` w warunku pętli robi to samo co `Date.now() > deadline`, ale
 * zapisuje krok i liczbę pozostałych pozycji; withCronRun pokazuje je w panelu /nimda/bledy i w logu.
 */
export type PartialSteps = Record<string, number>

const store = new AsyncLocalStorage<PartialSteps>()

/** Uruchamia zadanie i zbiera kroki przerwane z braku czasu. */
export async function collectPartial<T>(run: () => Promise<T>): Promise<{ value: T; partial: PartialSteps }> {
  const partial: PartialSteps = {}
  const value = await store.run(partial, run)
  return { value, partial }
}

/** Czy skończył się czas. Tak → zapisuje, że krok `step` zostawił `left` pozycji na następny przebieg. */
export function outOfTime(deadline: number | undefined, step: string, left: number): boolean {
  if (!deadline || Date.now() <= deadline) return false
  const s = store.getStore()
  if (s && left > 0) s[step] = (s[step] ?? 0) + left
  return true
}

/** Opis do panelu, np. „Zabrakło czasu, na następny przebieg zostało: przypomnienia o autach 40”. */
export function partialText(partial: PartialSteps): string | null {
  const steps = Object.entries(partial)
  if (!steps.length) return null
  return `${PARTIAL_PREFIX}, na następny przebieg zostało: ${steps.map(([k, n]) => `${k} ${n}`).join(', ')}`
}
