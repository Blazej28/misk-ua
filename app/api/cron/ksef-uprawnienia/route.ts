import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runKsefPermissionsRefresh } from '@/lib/ksef/permissions'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/ksef-uprawnienia — ciche odświeżanie listy „Uprawnienia w KSeF i w MiSK” raz na dobę
 * (wywoływany z /api/cron/daily): firmy z aktywnym tokenem KSeF, lista zapisywana w ksef_permission_snapshots.
 * Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const refresh = await runKsefPermissionsRefresh(Date.now() + 270_000).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ refresh })
}

export const GET = withCronRun('ksef-uprawnienia', handler)
