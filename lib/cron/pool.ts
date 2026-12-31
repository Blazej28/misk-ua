/**
 * Równoległe przetwarzanie listy w cronach: najwyżej `concurrency` zadań naraz, w kolejności listy.
 * `canStart()` sprawdzane przed każdym nowym zadaniem (np. czy zostało dość czasu w partii) –
 * gdy zwróci false, nowe zadania nie startują, a trwające kończą się normalnie.
 * Wyjątek jednego zadania nie przerywa pozostałych (trafia do wyniku jako `error`).
 */
export type PoolResult<T, R> = { item: T; value?: R; error?: unknown }

export async function runPool<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
  canStart: () => boolean = () => true,
): Promise<PoolResult<T, R>[]> {
  const results: PoolResult<T, R>[] = []
  let next = 0
  const limit = Math.max(1, Math.floor(concurrency) || 1)

  async function worker() {
    while (next < items.length && canStart()) {
      const item = items[next++]
      try {
        results.push({ item, value: await fn(item) })
      } catch (error) {
        results.push({ item, error })
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

/** Liczba z env (np. KSEF_SYNC_CONCURRENCY), w granicach 1..max. */
export function envConcurrency(name: string, fallback: number, max = 16): number {
  const n = Math.floor(Number(process.env[name]))
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(n, max)
}
