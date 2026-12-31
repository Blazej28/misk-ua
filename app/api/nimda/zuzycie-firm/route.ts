import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { companyFootprint } from '@/lib/billing/company-footprint'
import { isMonth } from '@/lib/billing/usage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/nimda/zuzycie-firm?month=YYYY-MM (superadmin i obsługa programu)
 * Zużycie per firma: AI (tokeny i koszt), pliki, rozmiar danych w bazie, WhatsApp/SMS, szacunek wg cennika.
 */
export async function GET(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'month_format')
  try {
    return NextResponse.json(await companyFootprint(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[nimda/zuzycie-firm]', (e as Error).message)
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message) || 'Błąd bazy')
  }
}
