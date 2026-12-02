import { createServiceRoleClient } from '@/lib/supabase/server'
import type { SessionUser } from '@/lib/session'
import { canSeeOfficeProfit } from '@/lib/office/time-core'

/**
 * Czy osoba jest właścicielem / administratorem biura dla swoich klientów.
 * Zwykła księgowa jest pracownikiem biura, gdy w którejś z jej firm jest też administrator biura
 * (rola globalna „Administrator biura” albo taka rola w firmie).
 */
export async function isOfficeOwner(user: SessionUser, scope: string[] | null): Promise<boolean> {
  if (user.role === 'super_admin' || user.role === 'accountant_admin') return true
  if (user.role !== 'accountant') return false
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
  return canSeeOfficeProfit(user.role, above)
}
