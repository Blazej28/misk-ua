import { NextResponse } from 'next/server'
import { requireCompanyAccess, type CompanyAccess } from '@/lib/auth/company-access'
import type { ModuleKey } from '@/lib/modules'
import { MODULES } from '@/lib/modules'
import { safeErrorText } from '@/lib/security/safe-error'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { AgencyRole, Permission, ViewArea } from '@/lib/team'

/** Wspólna kontrola dostępu tras modułów branżowych: obszar (domyślnie Faktury i sprzedaż) i włączony moduł. */
export async function guardModule(
  module: ModuleKey,
  companyId: string | null | undefined,
  write = false,
  area: Extract<ViewArea, Permission> = 'invoices',
  agencyRoles?: AgencyRole[],
): Promise<{ userId: string; access: CompanyAccess; error?: undefined } | { userId?: undefined; error: NextResponse }> {
  const g = await requireCompanyAccess(companyId, {
    permission: write ? area : undefined,
    view: write ? undefined : area,
    module,
    write,
    agencyRoles,
  })
  return g.error ? { error: g.error } : { userId: g.access.user.id, access: g.access }
}

/** Firma rekordu z adresu + sprawdzenie dostępu do niej. */
export async function guardModuleRow(
  module: ModuleKey,
  table: string,
  id: string,
  write = false,
  area: Extract<ViewArea, Permission> = 'invoices',
  agencyRoles?: AgencyRole[],
) {
  const { data } = /^[0-9a-f-]{36}$/i.test(id)
    ? await createServiceRoleClient().from(table).select('company_id').eq('id', id).maybeSingle()
    : { data: null }
  const companyId = (data as { company_id?: string } | null)?.company_id
  if (!companyId) return { error: NextResponse.json({ error: 'Nie znaleziono.' }, { status: 404 }) }
  const g = await guardModule(module, companyId, write, area, agencyRoles)
  return g.error ? { error: g.error } : { companyId, userId: g.userId, access: g.access }
}

/** Odpowiedź trasy: dane albo błąd po polsku; brak tabeli = migracja jeszcze nie przeszła. */
export function moduleResult(module: ModuleKey, r: object | { error: string }, status = 200) {
  if (!('error' in r)) return NextResponse.json(r, { status })
  const m = String(r.error)
  if (/relation .* does not exist|schema cache|Could not find the table/i.test(m)) {
    const label = MODULES.find(x => x.key === module)?.label ?? ''
    const error = `Moduł „${label}” czeka na aktualizację bazy. Spróbuj ponownie za kilka minut.`
    return NextResponse.json({ error, needsMigration: true }, { status: 503 })
  }
  return NextResponse.json({ error: safeErrorText(m) }, { status: 400 })
}
