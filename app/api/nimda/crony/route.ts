import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdmin } from '@/lib/company-lifecycle'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET → ostatni przebieg każdego zadania okresowego (cron_heartbeats): start, koniec, status, ostatni błąd. */
export async function GET() {
  const guard = await requireSuperAdmin()
  if (guard.error) return guard.error
  const { data, error } = await createServiceRoleClient()
    .from('cron_heartbeats')
    .select(
      'job, last_started_at, last_finished_at, last_duration_ms, last_status, last_ok_at, last_error_at, last_error',
    )
    .order('job')
    .limit(200)
  if (error) {
    const missing = /cron_heartbeats/.test(error.message)
    return NextResponse.json(
      {
        success: false,
        error: missing
          ? 'Brak tabeli przebiegów – migracja 390-crony-ostatni-przebieg.sql'
          : safeErrorText(error.message),
      },
      { status: missing ? 503 : 500 },
    )
  }
  return NextResponse.json({ success: true, jobs: data ?? [] })
}
