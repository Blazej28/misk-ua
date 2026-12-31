import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { canSeePayrollLists } from '@/lib/hr-split'
import { NO_ACCESS, keepsFullBooks, loadLists } from '@/lib/hr/payroll-view-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET /api/hr/payroll-view?companyId=… – „Listy płac od kadr”: gotowe listy płac firmy (bez wersji roboczych)
 * z kwotami do zaksięgowania. Dla osób z „Kadry i płace” albo „Listy płac od kadr: tylko podgląd”.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && !canSeePayrollLists(g.access.permissions)) return jsonError(403, NO_ACCESS)
  try {
    const lists = await loadLists(companyId!)
    const canBook = g.access.isSuperAdmin || g.access.permissions.includes('finance')
    return NextResponse.json({ lists, canBook, fullBooks: await keepsFullBooks(companyId!) })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
