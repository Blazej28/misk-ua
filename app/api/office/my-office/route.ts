import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireUser } from '@/lib/auth/company-access'

export const dynamic = 'force-dynamic'

/**
 * GET /api/office/my-office — firmy, które mogą być „firmą biura” w Panelu biura (czas pracy, rentowność,
 * liczniki, Fakturowanie biura): firmy (nieusunięte), w których osoba jest Właścicielem albo Administratorem.
 */
export async function GET() {
  const u = await requireUser()
  if (u.error) return u.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_users')
    .select('role, companies!inner(id, name, nip, deleted_at)')
    .eq('user_id', u.user.id)
    .in('role', ['company_owner', 'company_admin'])
    .is('companies.deleted_at', null)
  if (error) return NextResponse.json({ success: false, error: 'Не вдалося завантажити компанії' }, { status: 500 })
  const seen = new Map<string, { id: string; name: string; nip: string | null; role: string }>()
  type Row = { role: string; companies: { id: string; name: string; nip: string | null } }
  for (const r of (data ?? []) as unknown as Row[]) {
    const c = r.companies
    if (seen.get(c.id)?.role === 'company_owner') continue
    seen.set(c.id, { id: c.id, name: c.name, nip: c.nip, role: r.role })
  }
  const companies = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return NextResponse.json({ success: true, companies }, { headers: { 'Cache-Control': 'no-store' } })
}
