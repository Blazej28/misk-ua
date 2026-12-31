import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { MODULE_KEYS, type ModuleKey } from '@/lib/modules'
import { getCompanyModules, setCompanyHiddenTabs, setCompanyModules } from '@/lib/modules/server'
import { readTabChanges } from '@/lib/modules/tabs'
import { noteModulesChanged } from '@/lib/onboarding/server'
import { addonStatus, modulePricing } from '@/lib/modules/addons'
import { companyAddonsView } from '@/lib/modules/addons-server'
import { getModulePlans } from '@/lib/modules/plans-server'
import { recommendModules } from '@/lib/modules/recommend'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/** Zmieniać moduły może tylko Właściciel firmy albo superadmin. */
function canEdit(access: { isSuperAdmin: boolean; role: string | null }) {
  return access.isSuperAdmin || access.role === 'company_owner'
}

/** Kody PKD firmy (główny i pozostałe) do poleceń modułów; przy błędzie pusto – lista działa bez poleceń. */
async function companyPkd(companyId: string): Promise<{ main: string | null; codes: string[] }> {
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('pkd_main, pkd_codes')
    .eq('id', companyId)
    .maybeSingle()
  const row = data as { pkd_main?: string | null; pkd_codes?: { code?: string; main?: boolean }[] | null } | null
  const list = Array.isArray(row?.pkd_codes) ? row.pkd_codes : []
  return {
    main: row?.pkd_main || list.find(c => c.main)?.code || null,
    codes: list.flatMap(c => (c.code ? [c.code] : [])),
  }
}

/** GET /api/company-modules?companyId=… — które moduły dodatkowe są w firmie włączone i które polecamy wg PKD. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  const [modules, pkd, addons, plans] = await Promise.all([
    getCompanyModules(companyId!),
    companyPkd(companyId!),
    companyAddonsView(companyId!),
    // Bez podziału lista działa dalej, tylko bez cen
    getModulePlans().catch(() => null),
  ])
  const today = new Date().toISOString().slice(0, 10)
  return NextResponse.json(
    {
      success: true,
      modules,
      // Płatne moduły z punktu widzenia tej firmy (podpis na liście modułów); przy błędzie odczytu bez podpisów
      plans,
      addonStatus:
        addons.failed || !plans
          ? {}
          : Object.fromEntries(
              MODULE_KEYS.filter(k => modulePricing(k, plans) === 'paid').map(k => [
                k,
                addonStatus(k, modules[k], addons, today),
              ]),
            ),
      canEdit: canEdit(g.access),
      hasPkd: !!pkd.main || pkd.codes.length > 0,
      // Najpierw to, czego firma jeszcze nie włączyła
      recommended: recommendModules(pkd.main, pkd.codes).sort(
        (a, b) => Number(modules[a.key]) - Number(modules[b.key]),
      ),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * PUT /api/company-modules { companyId, modules: { projects: false, … } }
 * Zapisuje włączone/wyłączone moduły (lib/modules/server.ts → setCompanyModules). Brakujące klucze zostają bez zmian.
 * Wyłączenie niczego nie kasuje: dane modułu wracają po ponownym włączeniu.
 * PUT { companyId, tabs: { '/hr/delegowanie': true } } – ukrywa (true) / pokazuje (false) pojedyncze zakładki w menu firmy.
 */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (!canEdit(g.access)) return jsonError(403, 'Moduły programu zmienia tylko właściciel firmy')
  if (body?.tabs) {
    const tabs = readTabChanges(body.tabs)
    if (!Object.keys(tabs).length) return jsonError(400, 'Nieznana zakładka')
    const t = await setCompanyHiddenTabs(companyId!, tabs)
    if (!t.ok) return jsonError(t.status, t.error)
    return NextResponse.json({ success: true, tabs: t.hidden }, { headers: { 'Cache-Control': 'no-store' } })
  }
  const input = body?.modules
  if (!input || typeof input !== 'object') return jsonError(400, 'Brak ustawień modułów')

  const changes: Partial<Record<ModuleKey, boolean>> = {}
  for (const k of MODULE_KEYS) if (typeof input[k] === 'boolean') changes[k] = input[k]
  const r = await setCompanyModules(companyId!, changes, {
    isSuperAdmin: g.access.isSuperAdmin,
    userId: g.access.user.id,
  })
  if (!r.ok) return jsonError(r.status, r.error)
  const next = r.modules
  // Profil działalności (onboarding) pamięta aktualny wybór i kto go zmienił
  await noteModulesChanged(companyId!, g.access.user.id, next)
  return NextResponse.json({ success: true, modules: r.modules }, { headers: { 'Cache-Control': 'no-store' } })
}
