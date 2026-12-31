import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess, jsonError } from '@/lib/auth/company-access'
import { SHOP_ACCESS } from '@/lib/ecommerce/access'
import { monthReport, reportCsv } from '@/lib/ecommerce/report'
import { shopFail } from '../_shared'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** GET /api/ecommerce/report?companyId=&month=RRRR-MM[&format=csv] — raport miesięczny dla księgowej. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const g = await requireCompanyAccess(companyId, SHOP_ACCESS)
  if (g.error) return g.error
  const month = sp.get('month') ?? ''
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return jsonError(400, 'Виберіть місяць')
  try {
    const r = await monthReport(companyId!, month)
    if (sp.get('format') === 'csv') {
      return new NextResponse(reportCsv(r), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="sprzedaz-internetowa-${month}.csv"`,
          'Cache-Control': 'no-store',
        },
      })
    }
    return NextResponse.json({ report: r }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return shopFail(e)
  }
}
