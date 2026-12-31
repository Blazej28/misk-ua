import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { envConcurrency, runPool } from '@/lib/cron/pool'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { db, runReminders } from '@/lib/bookings/server'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/wizyty — co godzinę: przypomnienia przed wizytą (wg ustawień firmy, bez dubli)
 * i zamykanie wygasłych propozycji terminów. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const deadline = Date.now() + 50_000
  try {
    const now = new Date()
    const until = new Date(now.getTime() + 8 * 86400000).toISOString()
    // Lista firm z bazy (DISTINCT, migracja 334) – dawniej 1000 wierszy ucinało listę firm (D2-02)
    const rpc = await db().rpc('misk_companies_with_bookings', { p_from: now.toISOString(), p_to: until })
    const ids: string[] = rpc.error
      ? [
          ...new Set(
            [
              ...(await fetchAll((a, b) =>
                db()
                  .from('booking_appointments')
                  .select('company_id')
                  .eq('status', 'confirmed')
                  .gt('starts_at', now.toISOString())
                  .lt('starts_at', until)
                  .order('id')
                  .range(a, b),
              )),
              ...(await fetchAll((a, b) =>
                db().from('booking_offers').select('company_id').eq('status', 'open').order('id').range(a, b),
              )),
            ].map(r => String(r.company_id)),
          ),
        ]
      : ((rpc.data ?? []) as unknown[]).map(r => String(typeof r === 'object' && r ? Object.values(r)[0] : r))
    // Co godzinę inna kolejność startu, żeby limit 50 s nie pomijał stale firm z końca listy
    const shift = ids.length ? Math.floor(Date.now() / 3_600_000) % ids.length : 0
    ids.push(...ids.splice(0, shift))
    const skip = await companiesWithModuleDisabled(ids, 'bookings')
    let reminders = 0
    let expired = 0
    // Kilka firm naraz; nowa firma startuje, dopóki nie minie limit czasu
    await runPool(
      ids.filter(id => !skip.has(id)),
      envConcurrency('WIZYTY_CONCURRENCY', 4),
      async id => {
        const r = await runReminders(id, now).catch(e => {
          console.error('[cron/wizyty]', id, (e as Error).message)
          return { reminders: 0, expired: 0 }
        })
        reminders += r.reminders
        expired += r.expired
      },
      () => Date.now() <= deadline,
    )
    return NextResponse.json({ companies: ids.length, reminders, expired })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('wizyty', handler)
