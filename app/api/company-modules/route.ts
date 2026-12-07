import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { noteModulesChanged } from '@/lib/onboarding/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { cleanDisabledModules, moduleFlags, MODULE_KEYS } from '@/lib/modules'
import { getCompanyModules } from '@/lib/modules/server'

export const dynamic = 'force-dynamic'

/** Zmieniać moduły może tylko Właściciel firmy albo superadmin. */
function canEdit(access: { isSuperAdmin: boolean; role: string | null }) {
  return access.isSuperAdmin || access.role === 'company_owner'
}

/** GET /api/company-modules?companyId=… — które moduły dodatkowe są w firmie włączone. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  return NextResponse.json(
    { success: true, modules: await getCompanyModules(companyId!), canEdit: canEdit(g.access) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * PUT /api/company-modules { companyId, modules: { projects: false, … } }
 * Zapisuje włączone/wyłączone moduły. Brakujące klucze zostają bez zmian.
 * Wyłączenie niczego nie kasuje: dane modułu wracają po ponownym włączeniu.
 */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId)
  if (g.error) return g.error
  if (!canEdit(g.access)) return jsonError(403, 'Moduły programu zmienia tylko właściciel firmy')
  const input = body?.modules
  if (!input || typeof input !== 'object') return jsonError(400, 'Brak ustawień modułów')

  const current = await getCompanyModules(companyId!)
  const next = { ...current }
  for (const k of MODULE_KEYS) {
    if (typeof input[k] === 'boolean') next[k] = input[k]
  }
  const disabled = cleanDisabledModules(MODULE_KEYS.filter(k => !next[k]))

  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('companies')
    .update({ disabled_modules: disabled, updated_at: new Date().toISOString() })
    .eq('id', companyId!)
  if (error) {
    const missing = /disabled_modules|schema cache|column/i.test(error.message)
    return jsonError(500, missing ? 'Brak kolumny w bazie. Uruchom skrypt scripts/040-moduly-firmy.sql.' : 'Nie udało się zapisać ustawień')
  }
  // Profil działalności (onboarding) pamięta aktualny wybór i kto go zmienił
  await noteModulesChanged(companyId!, g.access.user.id, next)
  return NextResponse.json({ success: true, modules: moduleFlags(disabled) }, { headers: { 'Cache-Control': 'no-store' } })
}
