import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/przechowalnia/server'
import { runTireReminders } from '@/lib/przechowalnia/notify'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/przechowalnia — raz dziennie (uruchamia /api/cron/daily): przypomnienia o sezonowej wymianie opon,
 * o końcu okresu przechowywania i o konieczności zakupu nowych opon. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  try {
    // Wszystkie strony (PostgREST oddaje najwyżej 1000 wierszy – reszta firm nie trafiała na listę pominiętych)
    const data = await fetchAll<{ company_id: string }>((from, to) =>
      db().from('tire_sets').select('company_id').eq('status', 'stored').order('id').range(from, to),
    )
    const ids = [...new Set(data.map(r => r.company_id))]
    const skip = await companiesWithModuleDisabled(ids, 'tire_storage')
    return NextResponse.json(await runTireReminders(Date.now() + 50_000, skip))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('przechowalnia', handler)
