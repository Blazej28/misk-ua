import { NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getSessionUser, type SessionUser } from '@/lib/session'
import { effectivePermissions, type Permission } from '@/lib/team'

/**
 * Wspólne sprawdzenie dostępu do firmy dla tras API.
 *
 * - użytkownik pochodzi z bazy (usunięte konto = brak dostępu, rola zawsze aktualna),
 * - dostęp ma tylko osoba z wierszem w company_users tej firmy (firma nieusunięta)
 *   albo superadmin; inne role „globalne” NIE dają dostępu do cudzych firm,
 * - opcjonalnie wymagane uprawnienie (np. 'invoices', 'ksef'), liczone tak samo jak w panelu Zespół.
 */

export interface CompanyAccess {
  user: SessionUser
  isSuperAdmin: boolean
  role: string | null
  permissions: Permission[]
}

const ROLE_ORDER = ['company_owner', 'company_admin', 'accountant', 'invoicer', 'viewer']

type Result<T> = ({ error?: undefined } & T) | { error: NextResponse }

export function jsonError(status: number, error: string) {
  return NextResponse.json({ success: false, error }, { status, headers: { 'Cache-Control': 'no-store' } })
}

export async function requireUser(): Promise<Result<{ user: SessionUser }>> {
  const user = await getSessionUser()
  if (!user) return { error: jsonError(401, 'Zaloguj się ponownie') }
  return { user }
}

/** Najmocniejsza rola z kilku wierszy company_users tej samej osoby. */
export function strongestMembership<T extends { role: string }>(rows: T[]): T | null {
  return [...rows].sort((a, b) => rank(a.role) - rank(b.role))[0] ?? null
}
function rank(role: string) {
  const i = ROLE_ORDER.indexOf(role)
  return i === -1 ? ROLE_ORDER.length : i
}

export async function requireCompanyAccess(
  companyId: string | null | undefined,
  opts: { permission?: Permission } = {},
): Promise<Result<{ access: CompanyAccess }>> {
  const u = await requireUser()
  if (u.error) return u
  const user = u.user
  if (!companyId) return { error: jsonError(400, 'Brak firmy') }

  const isSuperAdmin = user.role === 'super_admin'
  if (isSuperAdmin) {
    return { access: { user, isSuperAdmin, role: null, permissions: effectivePermissions('company_owner') } }
  }

  const supabase = createServiceRoleClient()
  const { data: rows } = await supabase
    .from('company_users')
    .select('role, permissions, companies!inner(deleted_at)')
    .eq('company_id', companyId)
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
  const m = strongestMembership((rows ?? []) as { role: string; permissions: string[] | null }[])
  if (!m) return { error: jsonError(403, 'Nie masz dostępu do tej firmy') }

  const permissions = effectivePermissions(m.role, m.permissions)
  if (opts.permission && !permissions.includes(opts.permission)) {
    return { error: jsonError(403, 'Nie masz uprawnień do tej operacji') }
  }
  return { access: { user, isSuperAdmin, role: m.role, permissions } }
}

/** Firmy (nieusunięte), do których użytkownik ma dostęp. null = wszystkie (tylko superadmin). */
export async function companyIdsForUser(user: SessionUser): Promise<string[] | null> {
  if (user.role === 'super_admin') return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('company_id, companies!inner(deleted_at)')
    .eq('user_id', user.id)
    .is('companies.deleted_at', null)
  return [...new Set((data ?? []).map((r: { company_id: string }) => r.company_id))]
}
