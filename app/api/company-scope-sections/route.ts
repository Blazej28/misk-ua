import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { isTeamAdminRole } from '@/lib/team'
import { isCompanyAccountantRole } from '@/lib/auth/accountant-hidden'
import { cleanScopeOn } from '@/lib/tax-forms'

export const dynamic = 'force-dynamic'

/** Działy wg formy firmy włącza Właściciel, Administrator, księgowa firmy albo superadmin. */
function canEdit(access: { isSuperAdmin: boolean; role: string | null }) {
  return access.isSuperAdmin || isTeamAdminRole(access.role) || isCompanyAccountantRole(access.role)
}

/**
 * PUT /api/company-scope-sections { companyId, on: ['pelna', 'vat', …] }
 * Działy księgowości pokazywane w menu mimo formy firmy (companies.scope_sections_on).
 * Działy pasujące do formy firmy pokazują się zawsze same; tu zapisujemy tylko ręczne włączenia.
 */
export async function PUT(request: NextRequest) {
  const body = await request.json().catch(() => null)
  const companyId = typeof body?.companyId === 'string' ? body.companyId : null
  const g = await requireCompanyAccess(companyId, { write: true })
  if (g.error) return g.error
  if (!canEdit(g.access)) return jsonError(403, 'Розділи обліку вмикає власник, адміністратор або бухгалтер фірми')
  const on = cleanScopeOn(body?.on)

  const supabase = createServiceRoleClient()
  const { error } = await supabase
    .from('companies')
    .update({ scope_sections_on: on, updated_at: new Date().toISOString() })
    .eq('id', companyId!)
  if (error) {
    const missing = /scope_sections_on|schema cache|column/i.test(error.message)
    return jsonError(
      500,
      missing
        ? 'У базі немає колонки. Запустіть скрипт scripts/248-rozdily-za-formoyu-vruchnu.sql.'
        : 'Не вдалося зберегти налаштування',
    )
  }
  return NextResponse.json({ success: true, on }, { headers: { 'Cache-Control': 'no-store' } })
}
