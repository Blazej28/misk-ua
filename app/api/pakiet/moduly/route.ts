import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { isModuleKey } from '@/lib/modules'
import { acceptAddon, companyAddonsView } from '@/lib/modules/addons-server'
import { setCompanyModules } from '@/lib/modules/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/pakiet/moduly { companyId, module, action: 'accept' | 'stop' } – dodatkowy moduł spoza pakietu:
 * „Zostaję z modułem” (zgoda na opłatę po darmowym okresie) albo „Wyłącz”. Tylko Właściciel firmy, jak przy modułach.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { write: true, view: 'team' })
  if (g.error) return g.error
  if (!g.access.isSuperAdmin && g.access.role !== 'company_owner')
    return jsonError(403, 'O dodatkowych modułach decyduje właściciel firmy')
  if (!isModuleKey(body.module)) return jsonError(400, 'Nie ma takiego modułu')
  if (body.action !== 'accept' && body.action !== 'stop') return apiError(400, 'unknown_action')
  const on = body.action === 'accept'
  // Zgodę na opłatę daje tylko sam właściciel, nie obsługa programu w jego imieniu
  if (on && (g.access.role !== 'company_owner' || g.access.previewBy))
    return jsonError(403, 'Na opłatę za moduł zgadza się właściciel firmy')
  try {
    if (on) {
      const r = await acceptAddon(companyId!, body.module, g.access.user.id)
      if ('error' in r) return jsonError(400, r.error)
    }
    const r = await setCompanyModules(
      companyId!,
      { [body.module]: on },
      { isSuperAdmin: g.access.isSuperAdmin, addonAccepted: on },
    )
    if (!r.ok) return jsonError(r.status, r.error)
    return NextResponse.json({ success: true, addons: await companyAddonsView(companyId!) })
  } catch (e) {
    console.error('[dodatkowe-moduly]', e)
    return jsonError(500, safeErrorText(e))
  }
}
