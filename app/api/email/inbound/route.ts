import { NextRequest, NextResponse, after } from 'next/server'
import { verifySvixSignature } from '@/lib/email/inbound-core'
import type { ReceivedEmailEvent } from '@/lib/email/inbound'
import { processEmailEvent, storeEmailEvent } from '@/lib/email/inbound-events'

export const dynamic = 'force-dynamic'
// Odczyt AI kilku załączników trwa – praca idzie w tle po odpowiedzi dla Resend
export const maxDuration = 300

/**
 * POST /api/email/inbound – webhook Resend „email.received” (faktury przekazane mailem na adres firmy).
 * Podpis Svix sprawdzany kluczem RESEND_INBOUND_WEBHOOK_SECRET. Zapisujemy zdarzenie, odpowiadamy 200, a załączniki
 * zapisujemy i odczytujemy w tle (lib/email/inbound.ts). Gdy zapis się nie uda – 503 i Resend ponowi (audyt PERF-10).
 * Ponowione zdarzenie nie dubluje dokumentów.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_INBOUND_WEBHOOK_SECRET
  if (!secret || !process.env.RESEND_API_KEY) {
    return NextResponse.json({ error: 'Odbiór maili nie jest skonfigurowany' }, { status: 503 })
  }
  const body = await request.text()
  const ok = verifySvixSignature(
    body,
    {
      id: request.headers.get('svix-id'),
      timestamp: request.headers.get('svix-timestamp'),
      signature: request.headers.get('svix-signature'),
    },
    secret,
  )
  if (!ok) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  let event: ReceivedEmailEvent
  try {
    event = JSON.parse(body) as ReceivedEmailEvent
  } catch {
    return NextResponse.json({ error: 'Bad JSON' }, { status: 400 })
  }
  if (event.type !== 'email.received') return NextResponse.json({ ignored: event.type })
  if (!event.data?.email_id) return NextResponse.json({ ignored: 'no email_id' })
  try {
    if ((await storeEmailEvent(event)) === 'known') return NextResponse.json({ received: true, duplicate: true })
  } catch (e) {
    console.error('[email/inbound] zapis zdarzenia:', (e as Error).message)
    return NextResponse.json({ error: 'Spróbuj ponownie później' }, { status: 503 })
  }
  after(async () => {
    try {
      console.info('[email/inbound]', event.data?.email_id, JSON.stringify(await processEmailEvent(event)))
    } catch (e) {
      console.error('[email/inbound]', (e as Error).message)
    }
  })
  return NextResponse.json({ received: true })
}
