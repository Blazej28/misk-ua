import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { closingStepsFor } from '@/lib/closing/steps-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/** GET /api/closing/steps?company_id&month=YYYY-MM — kroki zamknięcia miesiąca (pasek w Rozliczeniu miesiąca). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const month = sp.get('month') ?? ''
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_month')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  try {
    const r = await closingStepsFor(companyId!, month, g.access)
    return NextResponse.json({ month, ...r }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
