import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { syncInfraCosts } from '@/lib/billing/own-cost'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/koszt-wlasny — raz dziennie (uruchamia /api/cron/daily): koszty Vercel (API rozliczeń)
 * i AI Gateway (wg modelu) z ostatnich 3 dni do infra_costs_daily (strona „Koszt MiSK”).
 * ?days=31 – uzupełnienie wstecz. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const days = Number(request.nextUrl.searchParams.get('days') ?? 3) || 3
  try {
    return NextResponse.json(await syncInfraCosts(days, Date.now() + 105_000))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('koszt-wlasny', handler)
