import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'
import { reconcilePendingKsefSends } from '@/lib/ksef/send-reconcile'
import { resumeStuckInboundEmails } from '@/lib/email/inbound'
import { resumeEmailEvents } from '@/lib/email/inbound-events'
import { resumeStuckWhatsApp } from '@/lib/whatsapp/meta-process'

/**
 * GET /api/cron/domykanie — co 15 minut (vercel.json): domyka pracę przerwaną w tle (audyt architektury 20.12.2026):
 * - KSeF: faktury „w trakcie wysyłki” i „przetwarzane” dłużej niż 10 min – status, UPO, powiadomienie o odrzuceniu (A-07),
 * - poczta: maile, których obsługa przerwała się przed zapisem w firmie (PERF-10),
 * - poczta: maile „w trakcie” odczytu dłużej niż 10 min – ponowny odczyt załączników (A-08),
 * - WhatsApp: wiadomości, których obsługa przerwała się po odpowiedzi do Meta – ponowna obsługa (A-08).
 * Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) return apiError(401, 'login')
  const deadline = Date.now() + 240_000
  const whatsapp = await resumeStuckWhatsApp(Date.now() + 40_000).catch(e => ({ error: safeErrorText(e) }))
  const emailEvents = await resumeEmailEvents(Date.now() + 30_000).catch(e => ({ error: safeErrorText(e) }))
  const email = await resumeStuckInboundEmails(Date.now() + 30_000).catch(e => ({ error: safeErrorText(e) }))
  const ksef = await reconcilePendingKsefSends(deadline).catch(e => ({ error: safeErrorText(e) }))
  return NextResponse.json({ ok: true, whatsapp, emailEvents, email, ksef })
}

export const GET = withCronRun('domykanie', handler)
