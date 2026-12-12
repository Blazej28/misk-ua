import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireUser } from '@/lib/auth/company-access'
import { INV_E } from '@/lib/investor/texts'
import { companyDetail, investorScope } from '@/lib/investor/server'

export const dynamic = 'force-dynamic'

/** GET /api/inwestor/[companyId] — szczegóły spółki w Panelu inwestora (tylko spółki z portfela osoby). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params
  const u = await requireUser()
  if (u.error) return u.error
  const { companies } = await investorScope(u.user)
  const c = companies.find(x => x.id === companyId)
  if (!c) return jsonError(404, INV_E.noAccess)
  return NextResponse.json(await companyDetail(c), { headers: { 'Cache-Control': 'no-store' } })
}
