/** Stan zadania okresowego do podglądu superadmina (bez zależności serwerowych – używa też ekran /nimda/bledy). */
export interface CronHeartbeat {
  job: string
  last_started_at: string | null
  last_finished_at: string | null
  last_duration_ms: number | null
  last_status: 'ok' | 'error' | null
  last_ok_at: string | null
  last_error_at: string | null
  last_error: string | null
}

/** Początek komunikatu o zadaniu, które skończyło się bez błędu, ale zabrakło mu czasu (lib/cron/partial.ts). */
export const PARTIAL_PREFIX = 'Zabrakło czasu'

export type CronState = 'ok' | 'error' | 'running' | 'interrupted'

/** Najdłuższy limit trasy crona (maxDuration 300 s) + zapas: start bez końca dłużej = funkcja przerwana. */
const INTERRUPTED_AFTER_MS = 6 * 60_000

export function cronState(h: CronHeartbeat, now = Date.now()): CronState {
  const started = h.last_started_at ? Date.parse(h.last_started_at) : 0
  const finished = h.last_finished_at ? Date.parse(h.last_finished_at) : 0
  if (started > finished) return now - started > INTERRUPTED_AFTER_MS ? 'interrupted' : 'running'
  return h.last_status === 'error' ? 'error' : 'ok'
}

export const CRON_STATE_LABEL: Record<CronState, string> = {
  ok: 'OK',
  error: 'Błąd',
  running: 'W toku',
  interrupted: 'Przerwane (bez końca)',
}
