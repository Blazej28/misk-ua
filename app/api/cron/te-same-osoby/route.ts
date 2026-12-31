import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runPersonOverlapScan } from '@/lib/hr/person-overlap/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/te-same-osoby — raz dziennie (uruchamia /api/cron/daily, po porannym pobraniu z KSeF):
 * pełne sprawdzenie, czy osoby z Kadr nie wystawiają firmie faktur kosztowych (NIP, PESEL, numer konta,
 * imię i nazwisko) i czy ktoś nie jest dwa razy w Kadrach; nowe pary → powiadomienie księgowej i osoby od Kadr.
 * Firmy, których nie zdąży sprawdzić, idą pierwsze następnego dnia. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  try {
    return NextResponse.json(await runPersonOverlapScan(Date.now() + 105_000))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('te-same-osoby', handler)
