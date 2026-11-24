import { NextRequest, NextResponse } from 'next/server'
import { runMonthlyPkdChecks } from '@/lib/pkd-check'

/**
 * GET /api/cron/pkd-check — comiesięczne sprawdzenie AI, czy usługi z faktur sprzedaży mieszczą się w PKD firmy.
 * Wywoływane z /api/cron/daily (plan Hobby: najwyżej 2 crony w vercel.json). Najwyżej 2 firmy na dzień.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const result = await runMonthlyPkdChecks(Date.now() + 280_000).catch(e => ({ error: (e as Error).message }))
  return NextResponse.json({ ok: true, result })
}
