import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runStatementReminders } from '@/lib/bank/statement-files'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/wyciagi-przypomnienia — raz dziennie (uruchamia /api/cron/daily): od 2. dnia miesiąca przypomina
 * klientom o wyciągach z banku za poprzedni miesiąc, z każdego rachunku, aż je wgrają.
 * Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) return apiError(401, 'login')
  try {
    return NextResponse.json(await runStatementReminders(Date.now() + 270_000))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('wyciagi-przypomnienia', handler)
