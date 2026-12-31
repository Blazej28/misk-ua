import { NextRequest, NextResponse } from 'next/server'
import { withCronRun } from '@/lib/cron/run'
import { isMissingTable } from '@/lib/db-missing'
import { apiError } from '@/lib/http/api-errors'
import { runAllMailing } from '@/lib/mailing/run'
import { cronAuthorized } from '@/lib/security/cron-auth'

/** GET /api/cron/mailing — co 15 minut (vercel.json): lista mailingowa. Authorization: Bearer <CRON_SECRET>. */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) return apiError(401, 'login')
  try {
    return NextResponse.json(await runAllMailing(Date.now() + 220_000))
  } catch (e) {
    if (isMissingTable(e as { message?: string })) return NextResponse.json({ skipped: 'migracja 534' })
    throw e
  }
}

export const GET = withCronRun('mailing', handler)
