import { NextRequest, NextResponse } from 'next/server'
import { runXmlBackfill } from '@/lib/ksef/xml-backfill'
import { startCronJob } from '@/lib/cron/self-call'
import { runPaidOnSpotBackfill } from '@/lib/invoicing/paid-on-spot'

/**
 * GET /api/cron/ksef-xml?hop=N — pobiera z KSeF treść (XML z pozycjami) faktur zakupowych, których jeszcze nie ma.
 * Uruchamiane z /api/cron/ksef-sync (plan Hobby: najwyżej 2 crony w vercel.json). Gdy po ~4,5 min zostają
 * jeszcze faktury, wywołuje samo siebie (najwyżej MAX_HOPS razy na dobę), więc duże zaległości schodzą w jedną noc.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

const MAX_HOPS = 20

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const hop = Math.max(0, Math.floor(Number(request.nextUrl.searchParams.get('hop')) || 0))
  const result = await runXmlBackfill(Date.now() + 270_000).catch(e => ({ error: (e as Error).message }))
  let next = false
  if ('remaining' in result && result.remaining > 0 && result.downloaded > 0 && !result.limited && hop + 1 < MAX_HOPS) {
    next = true
    await startCronJob(`/api/cron/ksef-xml?hop=${hop + 1}`, secret)
  } else {
    // Faktury „zapłacono gotówką / kartą” z pobranego XML: oznacz jako zapłacone, karty sprawdź na wyciągu
    await runPaidOnSpotBackfill(Date.now() + 20_000).catch(e => console.error('[ksef-xml] paid-on-spot:', (e as Error).message))
    // XML pobrany: AI przypisuje kategorie nowym fakturom zakupowym (firmy z kategoriami branżowymi)
    await startCronJob('/api/cron/invoice-categories', secret)
  }
  return NextResponse.json({ ok: true, hop, next, result })
}
