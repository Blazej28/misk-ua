import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { pendingForUser } from '@/lib/approvals/server'

export const dynamic = 'force-dynamic'

/** GET /api/approvals/mine?company_id=… – faktury czekające na decyzję zalogowanej osoby (administrator widzi wszystkie). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'accounting' })
  if (g.error) return g.error
  const isAdmin = g.access.isSuperAdmin || isTeamAdminRole(g.access.role)
  try {
    return NextResponse.json({ items: await pendingForUser(companyId!, g.access.user.id, isAdmin) })
  } catch {
    return NextResponse.json({ items: [] })
  }
}
