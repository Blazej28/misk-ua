import type { TeamAccess } from '@/lib/team-server'
import type { Permission } from '@/lib/team'

/**
 * Nadawać rolę administratora i uprawnienie „team” może tylko właściciel,
 * administrator albo superadmin (żeby fakturzysta z prawem zapraszania nie mógł się „awansować”).
 */
export function grantError(access: TeamAccess, role: string, permissions: Permission[]): string | null {
  const strong =
    access.isSuperAdmin || access.membership?.role === 'company_owner' || access.membership?.role === 'company_admin'
  if (strong) return null
  if (role === 'company_admin') return 'Rolę administratora może nadać tylko właściciel lub administrator'
  if (permissions.includes('team')) return 'Prawo zarządzania zespołem może nadać tylko właściciel lub administrator'
  return null
}
