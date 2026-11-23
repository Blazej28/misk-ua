import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { getUsage, isMonth } from '@/lib/billing/usage'

export const dynamic = 'force-dynamic'

/** GET /api/billing/usage?company_id=…&month=YYYY-MM → licznik zużycia firmy w miesiącu. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const month = request.nextUrl.searchParams.get('month') ?? new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return NextResponse.json({ error: 'Nieprawidłowy miesiąc' }, { status: 400 })
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json({ month, usage: await getUsage(companyId!, month) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
