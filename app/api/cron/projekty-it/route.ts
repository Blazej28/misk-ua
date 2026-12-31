import { NextRequest, NextResponse } from 'next/server'
import { withCronRun } from '@/lib/cron/run'
import { apiError } from '@/lib/http/api-errors'
import { runRenewalReminders } from '@/lib/it-projects/renewals'
import { runProjectServiceCosts } from '@/lib/it-projects/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * GET /api/cron/projekty-it — raz dziennie (uruchamia /api/cron/daily): koszty usług projektów informatycznych
 * z portali (Vercel, GitHub, AWS, OpenAI, Anthropic, DigitalOcean) i stałe opłaty nowego miesiąca,
 * a przed nimi przypomnienia w dzwonku o końcu domeny lub usługi (30, 7 i 1 dzień wcześniej).
 * Błąd jednego portalu zapisuje się przy usłudze. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) return apiError(401, 'login')
  const start = Date.now()
  const renewals = await runRenewalReminders(start + 40_000).catch(e => ({ error: safeErrorText(e) }))
  try {
    return NextResponse.json({ ...(await runProjectServiceCosts(start + 240_000)), renewals })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e), renewals })
  }
}

export const GET = withCronRun('projekty-it', handler)
