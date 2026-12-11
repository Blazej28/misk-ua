import { NextRequest, NextResponse } from 'next/server'
import { deliverDueReminders } from '@/lib/si-msk/reminders'
import { deliverBriefs } from '@/lib/si-msk/brief'

/** Co godzinę: przypomnienia MiSKi i poranne briefy, których czas minął (push + WhatsApp). Autoryzacja: Authorization: Bearer <CRON_SECRET>. */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const reminders = await deliverDueReminders()
    // poranny brief MiSKi (etap 5) – osobno, żeby błąd jednego nie blokował drugiego
    const briefs = await deliverBriefs().catch(e => ({ error: (e as Error).message }))
    return NextResponse.json({ ...reminders, briefs })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
