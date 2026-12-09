import { NextRequest, NextResponse } from 'next/server'
import { runBillingCron } from '@/lib/comm-billing/server'

/**
 * GET /api/cron/comm-billing — co godzinę (vercel.json): rozliczenie wiadomości bez statusu doręczenia,
 * rzeczywiste koszty Twilio, opłaty miesięczne (wariant, numer od MiSK – raz w miesiącu), wygasłe pakiety.
 * Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 60
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const r = await runBillingCron(Date.now() + 50_000).catch(e => ({ error: (e as Error).message }))
  return NextResponse.json(r)
}
