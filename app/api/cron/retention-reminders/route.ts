import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runRetentionReminders } from '@/lib/invoicing/retention-reminders'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/** GET /api/cron/retention-reminders — przypomnienia o zwrocie kaucji (logika w lib/invoicing/retention-reminders.ts). */
async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  try {
    const r = await runRetentionReminders(Date.now() + 50_000)
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export const GET = withCronRun('retention-reminders', handler)
