import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runBankAudit } from '@/lib/bank/audit'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/bank-audit — codzienny przegląd wyciągów (wywoływany z /api/cron/daily):
 * odpina błędne automatyczne dopasowania zasileń przedpłat i przelewów do urzędów, zakłada konta przedpłatowe
 * rozpoznane z wyciągów. Poprawki i rzeczy do sprawdzenia trafiają do /nimda/bledy. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const audit = await runBankAudit(Date.now() + 270_000).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ audit })
}

export const GET = withCronRun('bank-audit', handler)
