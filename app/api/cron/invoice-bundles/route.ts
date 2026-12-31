import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { processPendingBundleParts, startBundleProcessing } from '@/lib/documents/bundle'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/invoice-bundles — odczyt faktur rozdzielonych z plików zbiorczych (wiele faktur w jednym PDF).
 * Uruchamiane od razu po wgraniu pliku i co godzinę; gdy zostały faktury, wywołuje się ponownie.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const result = await processPendingBundleParts({ deadline: Date.now() + 240_000, concurrency: 5 }).catch(e => ({
    error: safeErrorText(e),
    left: false,
  }))
  if ('left' in result && result.left) await startBundleProcessing()
  return NextResponse.json({ ok: true, result })
}

export const GET = withCronRun('invoice-bundles', handler)
