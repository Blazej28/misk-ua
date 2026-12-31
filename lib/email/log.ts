import { DEMO_BLOCKED_MESSAGE } from '@/lib/demo/kinds'

/**
 * Nieudana wysyłka e-maila z zadania w tle w logu serwera. Blokada demo to zamierzone działanie (do kont demo nic nie
 * wychodzi), więc idzie jako informacja – w logu błędów zostają tylko prawdziwe awarie.
 */
export function logMailError(label: string, error: string) {
  if (error === DEMO_BLOCKED_MESSAGE) console.info(label, error)
  else console.error(label, error)
}
