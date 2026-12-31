import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { processPendingEvents } from '@/lib/events/outbox'
import { refreshSentSubmissions } from '@/lib/mf/status-server'
import { safeErrorText } from '@/lib/security/safe-error'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/zdarzenia – co godzinę (vercel.json): ponawia kroki zdarzeń, które się nie udały
 * (np. prowizja biura albo dostarczenie faktury do nabywcy w MiSK po wystawieniu). Bez zaległości kończy się od razu.
 * Pobiera też status i UPO deklaracji wysłanych do urzędu (audyt 360, PERF-20: raz dziennie to za rzadko po terminie JPK).
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const r = await processPendingEvents(Date.now() + 70_000)
  const mfUpo = await refreshSentSubmissions({ deadline: Date.now() + 25_000 }).catch(e => ({
    error: safeErrorText(e),
  }))
  return NextResponse.json({ ok: true, ...r, mfUpo })
}

export const GET = withCronRun('zdarzenia', handler)
