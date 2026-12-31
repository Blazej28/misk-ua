import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { costReportCsv, isMonth, miskaCostReport } from '@/lib/si-msk/cost-report'
import { MODEL_PRICES } from '@/lib/si-msk/pricing'

export const dynamic = 'force-dynamic'

/**
 * GET /api/nimda/koszt-miski?month=YYYY-MM[&format=csv]
 * Zużycie i koszt MiSKi na firmy w miesiącu – superadmin i obsługa programu. Nic nie fakturuje.
 */
export async function GET(request: NextRequest) {
  const g = await requireServiceAccess()
  if (g.error) return g.error
  const sp = request.nextUrl.searchParams
  const month = sp.get('month') || new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'month_format')
  try {
    const report = await miskaCostReport(month)
    if (sp.get('format') === 'csv') {
      return new NextResponse(costReportCsv(report), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="koszt-miski-${month}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    return NextResponse.json(
      { success: true, ...report, prices: MODEL_PRICES },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    console.error('[nimda/koszt-miski]', (e as Error).message)
    return apiError(500, 'database')
  }
}
