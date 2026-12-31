import vercelConfig from '@/vercel.json'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { CronHeartbeat } from '@/lib/cron/heartbeat-core'
import { cronSchedule, summarizeCrons } from '@/lib/nimda/mission-control'

/**
 * Strażnik zadań automatycznych (co 15 min z /api/cron/infrastruktura): zadanie z harmonogramu, które od dwóch
 * odstępów nie skończyło się poprawnie – także takie, które w ogóle nie wystartowało – trafia do logu jako błąd
 * (alert w logach Vercela) i na kartę „Zadania automatyczne” w panelu superadmina (audyt architektury 20.12.2026).
 */
export async function cronWatchdog(now = Date.now()): Promise<{ stale: string[]; interrupted: string[] }> {
  const { data, error } = await createServiceRoleClient()
    .from('cron_heartbeats')
    .select(
      'job, last_started_at, last_finished_at, last_duration_ms, last_status, last_ok_at, last_error_at, last_error',
    )
    .limit(500)
  if (error) throw new Error(`Strażnik cronów: ${error.message}`)
  const s = summarizeCrons(
    (data ?? []) as CronHeartbeat[],
    cronSchedule((vercelConfig as { crons?: { path: string; schedule: string }[] }).crons ?? []),
    now,
  )
  if (s.stale.length) console.error('[cron-watchdog] dawno bez udanego przebiegu:', s.stale.join(', '))
  if (s.interrupted.length) console.error('[cron-watchdog] przerwane bez końca:', s.interrupted.join(', '))
  return { stale: s.stale, interrupted: s.interrupted }
}
