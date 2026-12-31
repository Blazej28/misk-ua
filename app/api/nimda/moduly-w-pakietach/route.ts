import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { getModulePlans, saveModulePlans } from '@/lib/modules/plans-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const failed = (e: unknown) => jsonError(safeErrorStatus(e), safeErrorText(e))

/** GET /api/nimda/moduly-w-pakietach (tylko superadmin) – w których pakietach każdy moduł jest w cenie. */
export async function GET() {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  try {
    return NextResponse.json({ plans: await getModulePlans() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return failed(e)
  }
}

/** PUT { plans: { contracts: { included: ['start', …], solo: true } } } – zapis zmienionych modułów, reszta bez zmian. */
export async function PUT(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const body = await request.json().catch(() => null)
  try {
    const r = await saveModulePlans(body?.plans)
    if ('error' in r) return jsonError(400, r.error)
    return NextResponse.json({ plans: r.plans })
  } catch (e) {
    return failed(e)
  }
}
