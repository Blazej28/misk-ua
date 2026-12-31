import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runBillingCron } from '@/lib/comm-billing/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/comm-billing — co godzinę (vercel.json): rozliczenie wiadomości bez statusu doręczenia,
 * opłaty miesięczne (wariant, numer od MiSK – raz w miesiącu), wygasłe pakiety.
 * Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const r = await runBillingCron(Date.now() + 50_000).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json(r)
}

export const GET = withCronRun('comm-billing', handler)
