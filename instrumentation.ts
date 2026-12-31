import type { Instrumentation } from 'next'
import { installConsoleRedaction } from '@/lib/security/console-redact'

/** Start serwera: błędy bazy trafiają do logów bez treści wierszy (audyt T2-04). */
export function register() {
  installConsoleRedaction()
}

/**
 * Każdy nieobsłużony błąd serwera (trasy API, strony, akcje) trafia do logów z trasą i identyfikatorem żądania,
 * żeby awarię dało się odnaleźć w logach Vercela (audyt architektury 20.12.2026 A-11).
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const e = err as Error & { digest?: string }
  const headers = request.headers as Record<string, string | string[] | undefined>
  const requestId = headers['x-vercel-id'] ?? headers['x-request-id'] ?? null
  console.error(
    '[request-error]',
    JSON.stringify({
      method: request.method,
      path: request.path,
      route: context.routePath,
      routeType: context.routeType,
      requestId,
      digest: e?.digest ?? null,
      message: e?.message ?? String(err),
    }),
    e?.stack ?? '',
  )
}
