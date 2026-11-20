import { NextRequest, NextResponse } from 'next/server'
import { runRetentionReminders } from '@/lib/invoicing/retention-reminders'

export const maxDuration = 60
export const dynamic = 'force-dynamic'

/** GET /api/cron/retention-reminders — przypomnienia o zwrocie kaucji (logika w lib/invoicing/retention-reminders.ts). */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    const r = await runRetentionReminders(Date.now() + 50_000)
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
