/**
 * Dane ekranu przypisane do kontekstu (np. „firma|miesiąc”). Odpowiedź starszego zapytania nigdy nie nadpisuje nowszej,
 * a dane innej firmy albo miesiąca nie są pokazywane nawet przez chwilę (audyt UX-03: A → B → A).
 */
export interface Loaded<T> {
  key: string
  data: T | null
  error: string | null
}

/** Stan tylko wtedy, gdy należy do tego kontekstu; inaczej „jeszcze nie wczytane”. */
export const forKey = <T>(state: Loaded<T> | null, key: string | null): Loaded<T> | null =>
  state && key !== null && state.key === key ? state : null

/**
 * Wczytywanie „tylko ostatnie się liczy”: nowe zapytanie przerywa poprzednie, a spóźniona odpowiedź przepada.
 * `load` zwraca true, gdy jego wynik trafił na ekran.
 */
export function createLatestLoader<T>(
  fetcher: (key: string, signal: AbortSignal) => Promise<T>,
  commit: (state: Loaded<T>) => void,
) {
  let current: AbortController | null = null
  return {
    async load(key: string): Promise<boolean> {
      current?.abort()
      const mine = (current = new AbortController())
      let state: Loaded<T>
      try {
        state = { key, data: await fetcher(key, mine.signal), error: null }
      } catch (e) {
        state = { key, data: null, error: e instanceof Error ? e.message : 'Nie udało się wczytać danych' }
      }
      if (current !== mine) return false
      commit(state)
      return true
    },
    cancel() {
      current?.abort()
      current = null
    },
  }
}
