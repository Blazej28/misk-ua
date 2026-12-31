import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'
import { OWNER_ROLES, resolveOfficeCompany } from '@/lib/office/office-company-core'

export const dynamic = 'force-dynamic'

/**
 * GET /api/office/my-office — firmy, które mogą być „firmą biura” w Panelu biura (czas pracy, rentowność,
 * liczniki, Fakturowanie biura): firmy (nieusunięte), w których osoba jest Właścicielem albo Administratorem.
 * `suggested` – firma, którą można przyjąć bez pytania; w demo żadna, bo tam firma Właściciela to przykładowy klient.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_users')
    .select('role, companies!inner(id, name, nip, is_demo, deleted_at)')
    .eq('user_id', u.user.id)
    .is('companies.deleted_at', null)
  if (error) return NextResponse.json({ success: false, error: 'Не вдалося завантажити компанії' }, { status: 500 })
  const seen = new Map<string, { id: string; name: string; nip: string | null; role: string }>()
  type Row = { role: string; companies: { id: string; name: string; nip: string | null; is_demo: boolean | null } }
  const rows = (data ?? []) as unknown as Row[]
  const memberships = rows.map(r => ({ company_id: r.companies.id, role: r.role }))
  for (const r of rows) {
    const c = r.companies
    if (!OWNER_ROLES.includes(r.role)) continue
    if (seen.get(c.id)?.role === 'company_owner') continue
    seen.set(c.id, { id: c.id, name: c.name, nip: c.nip, role: r.role })
  }
  const companies = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  const only = resolveOfficeCompany(memberships, null)
  const suggested = rows.some(r => r.companies.id === only && r.companies.is_demo) ? null : only
  return NextResponse.json({ success: true, companies, suggested }, { headers: { 'Cache-Control': 'no-store' } })
}
