import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { companyFootprint } from '@/lib/billing/company-footprint'
import { isMonth } from '@/lib/billing/usage'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/nimda/zuzycie-firm?month=YYYY-MM (tylko superadmin)
 * Zużycie per firma: AI (tokeny i koszt), pliki, rozmiar danych w bazie, WhatsApp/SMS, szacunek wg cennika.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return jsonError(400, 'Miesiąc w formacie RRRR-MM')
  try {
    return NextResponse.json(await companyFootprint(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[nimda/zuzycie-firm]', (e as Error).message)
    return jsonError(500, (e as Error).message || 'Błąd bazy')
  }
}
