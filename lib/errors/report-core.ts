/** Wspólne dla przeglądarki i serwera: dziennik błędów widzianych przez użytkowników (user_error_events). */

export const ERROR_SOURCES = ['toast', 'page', 'script', 'audit'] as const
export type ErrorSource = (typeof ERROR_SOURCES)[number]

export const ERROR_SOURCE_LABEL: Record<ErrorSource, string> = {
  toast: 'Komunikat',
  page: 'Błąd strony',
  script: 'Błąd w przeglądarce',
  audit: 'Strażnik wyciągów (poprawka automatyczna)',
}

const MAX_MESSAGE = 1000
const MAX_DETAIL = 2000

/** Treść komunikatu: tekst, bez nadmiarowych spacji, najwyżej 1000 znaków. Pusty → null. */
export function cleanErrorMessage(v: unknown): string | null {
  const s = (typeof v === 'string' ? v : v instanceof Error ? v.message : v == null ? '' : String(v))
    .replace(/\s+/g, ' ')
    .trim()
  return s ? s.slice(0, MAX_MESSAGE) : null
}

/** Szczegóły (np. plik, stos wywołań) jako mały obiekt JSON albo null. */
export function cleanErrorDetail(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const out: Record<string, string> = {}
  let size = 0
  for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 10)) {
    if (val == null) continue
    const s = String(val).slice(0, MAX_DETAIL - size)
    if (!s) break
    out[k.slice(0, 40)] = s
    size += s.length
  }
  return Object.keys(out).length ? out : null
}
