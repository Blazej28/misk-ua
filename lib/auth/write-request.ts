import { headers } from 'next/headers'

/** Nagłówek z metodą żądania: ustawia go zawsze proxy.ts (wartość przysłana z zewnątrz jest nadpisywana). */
export const METHOD_HEADER = 'x-misk-method'

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Czy bieżące żądanie API może zmieniać dane (POST, PUT, PATCH, DELETE). Dzięki temu rola „Tylko podgląd”
 * jest blokowana we wszystkich trasach od razu, także nowych; trasa, która tylko czyta albo zapisuje własne
 * sprawy osoby (np. „przeczytane”, podpis e-mail), mówi to wprost: `write: false`.
 * Poza żądaniem (cron, testy, skrypty) = false.
 */
export async function isWriteRequest(): Promise<boolean> {
  try {
    const method = (await headers()).get(METHOD_HEADER)
    return !!method && !READ_METHODS.has(method.toUpperCase())
  } catch {
    return false
  }
}
