import { NextRequest, NextResponse } from 'next/server'
import { getRequestUser } from '@/lib/session'
import { getNbpRateBefore } from '@/lib/invoicing/nbp'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/exchange-rate?currency=EUR&date=2026-11-19 — kurs NBP z dnia roboczego przed datą. */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const sp = request.nextUrl.searchParams
  const currency = sp.get('currency') ?? ''
  const date = sp.get('date') ?? new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Nieprawidłowa data' }, { status: 400 })
  try {
    return NextResponse.json(await getNbpRateBefore(currency, date))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 })
  }
}
