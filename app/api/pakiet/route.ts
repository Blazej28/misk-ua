import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, guardCompanyAdmin } from '@/lib/invoicing/api-guard'
import { chooseCompanyPackage, companyPackageView } from '@/lib/service-panel/packages'
import { companyAddonsView } from '@/lib/modules/addons-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET /api/pakiet?companyId= – pakiet MiSK firmy (obecny, okres próbny, wybrany) i cennik pakietów. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await guardCompany(companyId, undefined, 'team')
  if (g.error) return g.error
  try {
    const [view, addons] = await Promise.all([companyPackageView(companyId!), companyAddonsView(companyId!)])
    return NextResponse.json({ ...view, addons }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PUT /api/pakiet { companyId, package_code } – firma wybiera pakiet (Właściciel/Administrator). */
export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await guardCompanyAdmin(companyId)
  if (g.error) return g.error
  const r = await chooseCompanyPackage(companyId!, body, g.user.id)
  if (r.error) return NextResponse.json({ error: r.error }, { status: 400 })
  return NextResponse.json({ ok: true, since: r.since })
}
