import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { apiError } from '@/lib/http/api-errors'
import { MODULE_KEYS, type ModuleKey } from '@/lib/modules'
import { getHiddenModules, getHiddenTabs, setHiddenModules, setMyHiddenTabs } from '@/lib/modules/server'
import { readTabChanges } from '@/lib/modules/tabs'

export const dynamic = 'force-dynamic'

/**
 * Moduły w MOIM menu (Ustawienia programu → „Moduły w moim menu”): każda osoba ukrywa u siebie to, czego nie potrzebuje.
 * Ukrycie nie wyłącza modułu w firmie i nie odbiera dostępu – moduł zostaje w „Więcej” i pod linkiem.
 * Tak samo pojedyncze zakładki („Zakładki w moim menu”, lib/modules/tabs.ts), np. „Delegowanie za granicę (A1)” bez całych Kadr.
 * GET ?companyId=… → { hidden, tabs }
 * PUT { companyId, hidden: { warehouse: true, … } } albo { companyId, tabs: { '/hr/delegowanie': true } } (true = ukryj, false = pokaż).
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { ownOnly: true })
  if (g.error) return g.error
  const userId = g.access.user.id
  const [hidden, tabs] = await Promise.all([getHiddenModules(companyId!, userId), getHiddenTabs(companyId!, userId)])
  return NextResponse.json({ hidden, tabs: tabs.mine }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: false })
  if (g.error) return g.error
  // „Widok jako” nie zmienia menu oglądanej osoby
  if (g.access.previewBy ?? g.access.user.previewBy)
    return jsonError(403, 'W podglądzie „jako użytkownik” nie można zapisywać')
  if (body?.tabs) {
    const tabs = readTabChanges(body.tabs)
    if (!Object.keys(tabs).length) return apiError(400, 'invalid_data')
    const t = await setMyHiddenTabs(companyId!, g.access.user.id, tabs)
    if (!t.ok) return jsonError(t.status, t.error)
    return NextResponse.json({ tabs: t.hidden }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const input = body?.hidden
  if (!input || typeof input !== 'object') return apiError(400, 'invalid_data')
  const changes: Partial<Record<ModuleKey, boolean>> = {}
  for (const k of MODULE_KEYS) if (typeof input[k] === 'boolean') changes[k] = input[k]
  const r = await setHiddenModules(companyId!, g.access.user.id, changes)
  if (!r.ok) return jsonError(r.status, r.error)
  return NextResponse.json({ hidden: r.hidden }, { headers: { 'Cache-Control': 'no-store' } })
}
