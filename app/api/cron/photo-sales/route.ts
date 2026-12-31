import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { draftPendingPhotoSales } from '@/lib/documents/photo-review'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/photo-sales — zaległe zdjęcia faktur sprzedaży spoza KSeF: szkic, a przy pewnym odczycie
 * od razu wystawiona (bez KSeF). Wywoływane z /api/cron/daily. Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const result = await draftPendingPhotoSales({ deadline: Date.now() + 270_000, max: 30 }).catch(e => ({
    error: safeErrorText(e),
  }))
  return NextResponse.json({ ok: true, result })
}

export const GET = withCronRun('photo-sales', handler)
