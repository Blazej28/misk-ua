import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runMonthlyPkdChecks } from '@/lib/pkd-check'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/pkd-check — comiesięczne sprawdzenie AI, czy usługi z faktur sprzedaży mieszczą się w PKD firmy.
 * Wywoływane z /api/cron/daily (plan Hobby: najwyżej 2 crony w vercel.json). Najwyżej 2 firmy na dzień.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const result = await runMonthlyPkdChecks(Date.now() + 280_000).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ ok: true, result })
}

export const GET = withCronRun('pkd-check', handler)
