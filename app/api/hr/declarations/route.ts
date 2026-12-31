import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { buildPayerYear } from '@/lib/payer/declarations'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/hr/declarations?company_id&year — PIT-11, PIT-4R, PIT-8AR i zestawienie ZUS z list płac. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const year = Number(sp.get('year') ?? new Date().getFullYear() - 1)
  const g = await requireCompanyAccess(companyId, { permission: 'hr', module: 'hr' })
  if (g.error) return g.error
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return apiError(400, 'invalid_year')
  try {
    return NextResponse.json(await buildPayerYear(companyId!, year), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
