import { createServiceRoleClient } from '@/lib/supabase/server'
import type { SessionUser } from '@/lib/session'
import { canSeeOfficeProfit } from '@/lib/office/time-core'
import { accountantRoleOf, resolveOfficeCompany, type Membership } from '@/lib/office/office-company-core'

/**
 * Czy osoba jest właścicielem / administratorem biura dla swoich klientów.
 * Zwykła księgowa jest pracownikiem biura, gdy w którejś z jej firm jest też administrator biura
 * (rola globalna „Administrator biura” albo taka rola w firmie).
 */
export async function isOfficeOwner(user: SessionUser, scope: string[] | null, memberships?: Membership[], officeId?: string | null): Promise<boolean> {
  if (user.role === 'super_admin' || user.role === 'accountant_admin') return true
  // Właściciel / Administrator firmy biura prowadzi biuro
  if (officeId && memberships?.some(m => m.company_id === officeId && (m.role === 'company_owner' || m.role === 'company_admin'))) return true
  // Rola konta bywa „client” u księgowej z rolą Księgowa w firmach (BUG-003) – liczy się rola w firmach
  const role = user.role === 'accountant' ? 'accountant' : memberships ? accountantRoleOf(memberships) : null
  if (role === 'accountant_admin') return true
  if (role !== 'accountant') return false
  const ids = scope ?? []
  if (!ids.length) return true
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('user_id, role, users:user_id (role)')
    .in('company_id', ids)
    .in('role', ['accountant', 'accountant_admin'])
    .neq('user_id', user.id)
    .limit(5000)
  const above = ((data ?? []) as unknown as { role: string; users: { role: string } | null }[]).some(
    r => r.role === 'accountant_admin' || r.users?.role === 'accountant_admin',
  )
  return canSeeOfficeProfit(role, above)
}

/** Przynależność osoby do firm (bez usuniętych). */
export async function userMemberships(userId: string): Promise<{ company_id: string; role: string }[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('company_id, role, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
    .limit(5000)
  return ((data ?? []) as { company_id: string; role: string }[]).map(r => ({ company_id: r.company_id, role: r.role }))
}

/**
 * Kontekst Panelu biura dla osoby: jej firmy, firma biura (wybrana w przeglądarce, parametr ?office=)
 * i czy widzi rentowność. Firma biura nie liczy się jako klient.
 */
export async function officeContext(user: SessionUser, scope: string[] | null, requestedOffice: string | null) {
  const memberships = await userMemberships(user.id)
  const office = resolveOfficeCompany(memberships, requestedOffice)
  const owner = await isOfficeOwner(user, scope, memberships, office)
  return { memberships, office, owner }
}
