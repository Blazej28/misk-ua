import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { getRequestUser } from '@/lib/session'
import { getNbuRate } from '@/lib/invoicing/nbu'
import { safeErrorText } from '@/lib/security/safe-error'
import { todayWarsaw } from '@/lib/hr/contract-period'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/exchange-rate?currency=EUR&date=2026-11-19 — kurs НБУ z dnia roboczego przed datą. */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const sp = request.nextUrl.searchParams
  const currency = sp.get('currency') ?? ''
  // Zły kod waluty to błąd żądania (400), nie awaria НБУ (502) – runda 4 audytu
  if (!/^[A-Z]{3}$/.test(currency)) return apiError(400, 'invalid_currency')
  const date = sp.get('date') ?? todayWarsaw()
  // Data z kalendarza: 2026-02-30 dawało kurs dla 2.03 (Date liczy dalej), 2026-13-01 – 502 „Invalid time value”
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`) : null
  if (!day || Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== date)
    return apiError(400, 'invalid_date')
  try {
    return NextResponse.json(await getNbuRate(currency, date))
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 502 })
  }
}
