import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { startCronJob } from '@/lib/cron/self-call'
import { runTenderSync } from '@/lib/tenders/sync'
import { cronAuthorized } from '@/lib/security/cron-auth'

/**
 * GET /api/cron/tenders?hop=N — codzienne pobieranie przetargów publicznych (Vercel Cron, ok. 6:00 czasu polskiego):
 * e-Zamówienia (BZP: ogłoszenia i wyniki) oraz TED. Pierwsze pobranie (miesiąc wstecz) może nie zmieścić się
 * w jednym wywołaniu – wtedy uruchamia kolejną partię (hop) od miejsca, w którym skończyło.
 * Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

const MAX_HOPS = 15

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET as string // sprawdzony w cronAuthorized
  if (!cronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const hop = Math.max(0, Math.floor(Number(request.nextUrl.searchParams.get('hop')) || 0))
  const db = createServiceRoleClient()
  const result = await runTenderSync(db, Date.now() + 270_000)
  let next: string | null = null
  // Gdy e-Zamówienia odmawiają (403 mimo przerw), nie dokładamy kolejnych zapytań – dokończy następne pobranie
  const blocked = [result.notices, result.results].some(r => 'error' in r && typeof r.error === 'string' && /HTTP 40[13]|HTTP 429/.test(r.error))
  if (!result.done && !blocked && hop + 1 < MAX_HOPS) next = await startCronJob(`/api/cron/tenders?hop=${hop + 1}`, secret)
  const { count } = await db.from('public_tenders').select('id', { count: 'exact', head: true }).eq('kind', 'notice').gte('deadline_at', new Date().toISOString())
  console.log(`[tenders] partia ${hop}:`, JSON.stringify({ ...result, active: count, next }))
  return NextResponse.json({ hop, ...result, active: count, next })
}
