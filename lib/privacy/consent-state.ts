/** Stan zgody na bieżącą politykę prywatności. `unknown` = nie udało się sprawdzić (to nie jest zgoda ani jej brak). */
export type ConsentStatus = 'accepted' | 'not_accepted' | 'unknown'

/** Stan z odpowiedzi GET /api/privacy-consent; wszystko, czego nie rozumiemy, to `unknown`. */
export function consentFrom(data: unknown): ConsentStatus {
  const status = (data as { status?: unknown } | null | undefined)?.status
  return status === 'accepted' || status === 'not_accepted' ? status : 'unknown'
}

/** Za ile ponowić sprawdzenie po nieudanej próbie: 5 s, potem dwa razy dłużej, najwyżej co 5 minut. */
export function consentRetryMs(attempt: number): number {
  return Math.min(300_000, 5_000 * 2 ** Math.min(attempt, 10))
}
