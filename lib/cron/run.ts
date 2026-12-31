import { NextResponse, type NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { collectPartial, partialText } from '@/lib/cron/partial'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'

/**
 * Wspólna obsługa tras /api/cron/*:
 * - błąd zadania = HTTP 500 (Vercel Cron i monitoring widzą nieudany przebieg; wcześniej trasy łapały błędy
 *   kroków w `{ error }` i zwracały 200),
 * - ślad przebiegu w tabeli cron_heartbeats (start, koniec, czas, ostatni błąd) – podgląd superadmina w /nimda/bledy.
 * Błędy pojedynczych firm w listach wyników (tablice) nie są błędem zadania – tylko `error` całej trasy albo kroku.
 */

const MAX_ERROR_LEN = 1000

/** Błędy zadania w odpowiedzi: `error` na górze albo w kroku (do 2 poziomów obiektów), krok uruchomiony w tle = 'failed'. */
export function cronErrors(body: unknown): string[] {
  const out: string[] = []
  const visit = (v: unknown, path: string, depth: number) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      const at = path ? `${path}.${k}` : k
      if (k === 'error' && x) out.push(`${path || 'zadanie'}: ${typeof x === 'string' ? x : JSON.stringify(x)}`)
      else if (x === 'failed') out.push(`${at}: nie wystartowało`)
      else if (depth < 2) visit(x, at, depth + 1)
    }
  }
  visit(body, '', 0)
  return out
}

/** Nazwa przebiegu: katalog trasy + część (`daily:kadry`), żeby równoległe części nie nadpisywały się nawzajem. */
export function cronJobName(job: string, request: { nextUrl: URL }): string {
  const part = request.nextUrl.searchParams.get('part')
  // Kolejni wykonawcy kolejki (lib/cron/jobs.ts) nie nadpisują stanu planowego przebiegu
  if (request.nextUrl.searchParams.has('worker')) return `${job}:kolejka`
  const catchup = request.nextUrl.searchParams.get('catchup')
  return part ? `${job}:${part}` : catchup ? `${job}:catchup` : job
}

async function beat(row: Record<string, unknown>) {
  try {
    const { error } = await createServiceRoleClient().from('cron_heartbeats').upsert(row, { onConflict: 'job' })
    if (error && !/cron_heartbeats/.test(error.message)) console.error('[cron] zapis przebiegu:', error.message)
  } catch (e) {
    console.error('[cron] zapis przebiegu:', (e as Error)?.message)
  }
}

export function withCronRun(job: string, handler: (request: NextRequest) => Promise<Response>) {
  return async (request: NextRequest): Promise<Response> => {
    // Bez sekretu: trasa sama odpowie 401 – nie zapisujemy przebiegu dla obcych wywołań
    if (!cronAuthorized(request)) return handler(request)
    // Środowisko odtworzone z kopii: żadnych zadań automatycznych do czasu uzgodnienia stanu (lib/kopie/tryb-odtworzenia.ts)
    if (isRecoveryMode()) return NextResponse.json({ skipped: RECOVERY_BLOCKED_MESSAGE }, { status: 503 })
    const name = cronJobName(job, request)
    const started = Date.now()
    await beat({ job: name, last_started_at: new Date(started).toISOString() })
    let res: Response
    let errors: string[] = []
    let partial: string | null = null
    try {
      const run = await collectPartial(() => handler(request))
      res = run.value
      partial = partialText(run.partial)
      const body = await res
        .clone()
        .json()
        .catch(() => null)
      errors = cronErrors(body)
      if (res.status >= 500 && !errors.length) errors = [`HTTP ${res.status}`]
      if (errors.length && res.status < 500) res = NextResponse.json(body, { status: 500 })
    } catch (e) {
      errors = [safeErrorText(e)]
      res = NextResponse.json({ error: errors[0] }, { status: 500 })
    }
    const finished = new Date().toISOString()
    const ok = errors.length === 0
    if (!ok) console.error(`[cron ${name}] błąd:`, errors.join(' | '))
    if (partial) console.warn(`[cron ${name}]`, partial)
    await beat({
      job: name,
      last_finished_at: finished,
      last_duration_ms: Date.now() - started,
      last_status: ok ? 'ok' : 'error',
      ...(ok
        ? {
            last_ok_at: finished,
            // Stan zostaje OK, a panel pokazuje pod zadaniem, co zostało
            ...(partial ? { last_error_at: finished, last_error: partial.slice(0, MAX_ERROR_LEN) } : {}),
          }
        : { last_error_at: finished, last_error: errors.join(' | ').slice(0, MAX_ERROR_LEN) }),
    })
    return res
  }
}
