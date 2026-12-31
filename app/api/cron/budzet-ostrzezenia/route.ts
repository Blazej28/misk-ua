import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runBudgetAlerts } from '@/lib/construction/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/budzet-ostrzezenia — raz dziennie (uruchamia /api/cron/daily): aktywne projekty z budżetem,
 * nowe ostrzeżenia (prognoza ponad budżet, przekroczone pozycje, opóźnione etapy, strata, brak gotówki)
 * → powiadomienie w dzwonku firmy z linkiem do projektu. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  try {
    return NextResponse.json(await runBudgetAlerts(Date.now() + 105_000))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('budzet-ostrzezenia', handler)
