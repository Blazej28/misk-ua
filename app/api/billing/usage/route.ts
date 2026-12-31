import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { getUsage, isMonth } from '@/lib/billing/usage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/billing/usage?company_id=…&month=YYYY-MM → licznik zużycia firmy w miesiącu (Właściciel, Administrator). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const month = request.nextUrl.searchParams.get('month') ?? new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'invalid_month')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  // Jak kafelek „Zużycie” w Ustawieniach: tylko Właściciel, Administrator i superadmin (R4-BFLA-01)
  if (!g.access.isSuperAdmin && !isTeamAdminRole(g.access.role))
    return NextResponse.json({ error: 'Zużycie firmy widzi Właściciel albo Administrator.' }, { status: 403 })
  try {
    return NextResponse.json(
      { month, usage: await getUsage(companyId!, month) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
