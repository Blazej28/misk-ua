import { NextRequest, NextResponse } from 'next/server'
import { runNoticeMatching, runNoticeReminders } from '@/lib/purchases/notices'

/**
 * GET /api/cron/purchase-notices – co godzinę (vercel.json): łączy zapowiedzi zakupów z fakturami, które przyszły
 * z dowolnego źródła (KSeF, mail, zdjęcie, import), i przypomina o zapowiedziach bez faktury od 14 dni.
 * Bez zapowiedzi kończy się od razu. Autoryzacja: Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 120
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const deadline = Date.now() + 100_000
  const matched = await runNoticeMatching(undefined, deadline - 15_000).catch(e => ({ error: (e as Error).message, results: [] }))
  const reminders = await runNoticeReminders(deadline).catch(e => ({ error: (e as Error).message }))
  return NextResponse.json({ ok: true, matched: matched.results.length, reminders })
}
