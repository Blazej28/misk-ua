import { NextRequest, NextResponse } from 'next/server'
import { deliverDueReminders } from '@/lib/si-msk/reminders'

/** Co godzinę: przypomnienia MiSKi, których czas minął (push + WhatsApp). Autoryzacja: Authorization: Bearer <CRON_SECRET>. */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    return NextResponse.json(await deliverDueReminders())
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
