import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { retryQueuedTemplates } from '@/lib/whatsapp/send'
import { metaConfigured } from '@/lib/whatsapp/meta'
import { remindOverdueCases } from '@/lib/messages/cases'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/**
 * GET /api/cron/whatsapp-queue — co godzinę (vercel.json): gdy ktoś ma wiadomości WhatsApp w kolejce,
 * a powiadomienie (szablon Meta) jeszcze mu nie wyszło, np. bo szablon czekał na zatwierdzenie, ponawia je.
 * Najwyżej jeden szablon na 23 h na numer. Przy okazji przypomina księgowym o sprawach klientów, które czekają
 * na odpowiedź dłużej niż 4 h (dzwonek i push, najwyżej raz na dobę na sprawę). Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  const cases = await remindOverdueCases().catch(e => ({ error: safeErrorText(e) }))
  if (!metaConfigured()) return NextResponse.json({ skipped: 'meta not configured', cases })
  const r = await retryQueuedTemplates()
  return NextResponse.json({ ...r, cases })
}

export const GET = withCronRun('whatsapp-queue', handler)
