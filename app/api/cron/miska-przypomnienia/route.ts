import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { deliverDueReminders } from '@/lib/si-msk/reminders'
import { deliverBriefs } from '@/lib/si-msk/brief'
import { deliverNightDigest } from '@/lib/push/night-digest'
import { cronAuthorized } from '@/lib/security/cron-auth'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { withCronRun } from '@/lib/cron/run'

/** Co godzinę: przypomnienia MiSKi, poranne briefy i (o 7:00) zbiorcze „Nowe w nocy”, których czas minął (push + WhatsApp). Autoryzacja: Authorization: Bearer <CRON_SECRET>. */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

async function handler(request: NextRequest) {
  if (!cronAuthorized(request)) {
    return apiError(401, 'login')
  }
  // Wspólny limit przebiegu: trasa ma 60 s, zostawiamy zapas na odpowiedź i zapis przebiegu
  const deadline = Date.now() + 50_000
  try {
    const reminders = await deliverDueReminders()
    // poranny brief MiSKi (etap 5) – osobno, żeby błąd jednego nie blokował drugiego
    const briefs = await deliverBriefs(new Date(), deadline).catch(e => ({ error: safeErrorText(e) }))
    // o 7:00 jeden zbiorczy dymek „Nowe w nocy” za powiadomienia wstrzymane w ciszy nocnej
    const nocne = await deliverNightDigest(new Date()).catch(e => ({ error: safeErrorText(e) }))
    return NextResponse.json({ ...reminders, briefs, nocne })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

export const GET = withCronRun('miska-przypomnienia', handler)
