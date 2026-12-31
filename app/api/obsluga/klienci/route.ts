import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { serviceClients } from '@/lib/service-panel/server'
import { isMonth } from '@/lib/billing/usage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/obsluga/klienci?month=RRRR-MM – Obsługa programu MiSK: wszystkie firmy i biura
 * (nazwa, NIP, rodzaj, biuro obsługujące, liczniki zużycia, kwota wg cennika). Bez danych firm.
 */
export async function GET(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month') ?? new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'month_format')
  try {
    return NextResponse.json(await serviceClients(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
