import { NextRequest, NextResponse } from 'next/server'
import { runBankAudit } from '@/lib/bank/audit'

/**
 * GET /api/cron/bank-audit — codzienny przegląd wyciągów (wywoływany z /api/cron/daily):
 * odpina błędne automatyczne dopasowania zasileń przedpłat i przelewów do urzędów, zakłada konta przedpłatowe
 * rozpoznane z wyciągów. Poprawki i rzeczy do sprawdzenia trafiają do /nimda/bledy. Authorization: Bearer <CRON_SECRET>.
 */
export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const audit = await runBankAudit(Date.now() + 270_000).catch(e => ({ error: (e as Error).message }))
  return NextResponse.json({ audit })
}
