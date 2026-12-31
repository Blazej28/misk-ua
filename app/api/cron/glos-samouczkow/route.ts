import { NextRequest, NextResponse } from 'next/server'
import { apiError } from '@/lib/http/api-errors'
import { withCronRun } from '@/lib/cron/run'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { recordMissingClips } from '@/lib/tour/record-missing'

/**
 * GET /api/cron/glos-samouczkow — co 10 minut: dogrywa głosem MiSKi (ElevenLabs) nowe i zmienione teksty samouczków
 * (lib/tour/record-missing.ts). Każdy tekst nagrywa się raz. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) return apiError(401, 'login')
  try {
    return NextResponse.json(await recordMissingClips(Date.now() + 240_000))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) })
  }
}

export const GET = withCronRun('glos-samouczkow', handler)
