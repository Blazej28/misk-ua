import { maskPesel } from '@/lib/security/pii'

/**
 * Logi serwera bez danych z bazy (audyt T2-04). Błąd Postgresa ma w `details` cały odrzucony wiersz („Failing row
 * contains (…)”, czyli e-mail, skrót hasła, PESEL) albo wartość klucza. Do naprawy wystarcza kod i komunikat, więc
 * w każdym `console.*` zamieniamy taki obiekt na { code, message }, a numery PESEL w tekstach maskujemy.
 */
type DbErrorLike = { message: string; code?: unknown; details?: unknown; hint?: unknown }

const isDbError = (v: unknown): v is DbErrorLike =>
  !!v &&
  typeof v === 'object' &&
  typeof (v as DbErrorLike).message === 'string' &&
  'code' in v &&
  ('details' in v || 'hint' in v)

export function redactLogArg(v: unknown): unknown {
  if (typeof v === 'string') return maskPesel(v)
  if (isDbError(v)) return { code: v.code ?? null, message: maskPesel(v.message) }
  return v
}

let installed = false

export function installConsoleRedaction(target: Pick<Console, 'error' | 'warn' | 'log' | 'info'> = console): void {
  if (target === console) {
    if (installed) return
    installed = true
  }
  for (const level of ['error', 'warn', 'log', 'info'] as const) {
    const original = target[level].bind(target)
    target[level] = (...args: unknown[]) => original(...args.map(redactLogArg))
  }
}
