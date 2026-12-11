import { NextRequest, NextResponse } from 'next/server'
import { runPersonOverlapScan } from '@/lib/hr/person-overlap/server'

/**
 * GET /api/cron/te-same-osoby — raz dziennie (uruchamia /api/cron/daily, po porannym pobraniu z KSeF):
 * pełne sprawdzenie, czy osoby z Kadr nie wystawiają firmie faktur kosztowych (NIP, PESEL, numer konta,
 * imię i nazwisko) i czy ktoś nie jest dwa razy w Kadrach; nowe pary → powiadomienie księgowej i osoby od Kadr.
 * Firmy, których nie zdąży sprawdzić, idą pierwsze następnego dnia. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    return NextResponse.json(await runPersonOverlapScan(Date.now() + 105_000))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message })
  }
}
