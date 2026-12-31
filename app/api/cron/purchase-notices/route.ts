import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { runNoticeMatching, runNoticeReminders } from '@/lib/purchases/notices'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/purchase-notices – co godzinę (vercel.json): łączy zapowiedzi zakupów z fakturami, które przyszły
 * z dowolnego źródła (KSeF, mail, zdjęcie, import), i przypomina o zapowiedziach bez faktury od 14 dni.
 * Bez zapowiedzi kończy się od razu. Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const deadline = Date.now() + 100_000
  const matched = await runNoticeMatching(undefined, deadline - 15_000).catch(e => ({
    error: safeErrorText(e),
    results: [],
  }))
  const reminders = await runNoticeReminders(deadline).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ ok: true, matched: matched.results.length, reminders })
}

export const GET = withCronRun('purchase-notices', handler)
