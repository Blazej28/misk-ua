import type { TeamAccess } from '@/lib/team-server'
import {
  agencyRole,
  effectiveModuleLevel,
  effectivePermissions,
  moduleLevelFor,
  moduleLevels,
  PERMISSION_KEYS,
  PERSON_MODULES,
  type ModuleLevel,
  type Permission,
} from '@/lib/team'

/**
 * Nadawać rolę administratora i uprawnienie „team” może tylko właściciel,
 * administrator albo superadmin (żeby fakturzysta z prawem zapraszania nie mógł się „awansować”).
 */
export function grantError(access: TeamAccess, role: string, permissions: Permission[]): string | null {
  // Rolę właściciela nadaje tylko obecny właściciel firmy albo superadmin (administrator nie)
  if (role === 'company_owner' && !(access.isSuperAdmin || access.membership?.role === 'company_owner')) {
    return 'Rolę właściciela może nadać tylko właściciel firmy'
  }
  // Główna księgowa zarządza tylko dostępem księgowych (może też wskazać kolejną główną księgową)
  if (access.chiefOnly) {
    if (role !== 'accountant') return 'Główna księgowa może nadawać tylko rolę Księgowa'
    if (permissions.includes('team')) return 'Prawo zarządzania zespołem może nadać tylko właściciel lub administrator'
    return notOwnedError(access, role, permissions)
  }
  const strong =
    access.isSuperAdmin || access.membership?.role === 'company_owner' || access.membership?.role === 'company_admin'
  if (strong) return null
  if (role === 'company_admin') return 'Rolę administratora może nadać tylko właściciel lub administrator'
  if (permissions.includes('team')) return 'Prawo zarządzania zespołem może nadać tylko właściciel lub administrator'
  return notOwnedError(access, role, permissions)
}

/**
 * Osoba z prawem zarządzania zespołem (nie Właściciel ani Administrator) nadaje tylko uprawnienia, które sama ma
 * (audyt B-05) – np. fakturzystka z „team” nie da komuś „Rachunki bankowe” ani „Zestawienia”.
 */
function notOwnedError(access: TeamAccess, role: string, permissions: Permission[]): string | null {
  if (!access.membership) return 'Nie masz dostępu do tej firmy'
  const own = new Set<string>(effectivePermissions(access.membership.role, access.membership.permissions))
  const missing = permissions.filter(p => (PERMISSION_KEYS as string[]).includes(p) && !own.has(p))
  if (missing.length) return 'Możesz nadać tylko uprawnienia, które sam masz'
  // Role w agencji nadaje Właściciel albo Administrator
  if (agencyRole(role, permissions)) return 'Brygadzistę i rekrutera dodaje właściciel lub administrator'
  const above = modulesAbove(access.membership, role, permissions)
  return above.length
    ? `Możesz nadać najwyżej taki dostęp, jaki sam masz. Zmniejsz dostęp tej osoby do: ${above.join(', ')}`
    : null
}

const RANK: Record<ModuleLevel, number> = { none: 0, view: 1, full: 2 }

/**
 * Moduły, do których osoba dostałaby większy dostęp niż nadający (audyt 360, SEC-06). Liczy się faktyczny poziom,
 * więc pominięcie wpisu „module:…” („Wg roli”) też nie obejdzie ograniczenia nadającego. Moduł, którego ani nadający,
 * ani nadawana osoba nie mają ustawionego osobno, zostaje jak dotąd wg ról i uprawnień.
 */
function modulesAbove(
  own: { role: string; permissions: string[] | null },
  role: string,
  permissions: readonly string[],
): string[] {
  const ownPerms = effectivePermissions(own.role, own.permissions)
  const ownLevels = moduleLevels(own.role, own.permissions)
  const newPerms = effectivePermissions(role, [...permissions])
  const newLevels = moduleLevels(role, permissions)
  return PERSON_MODULES.filter(({ key }) => {
    if (!moduleLevelFor(ownLevels, key) && !moduleLevelFor(newLevels, key)) return false
    const mine = effectiveModuleLevel(own.role, ownPerms, ownLevels, key)
    return RANK[effectiveModuleLevel(role, newPerms, newLevels, key)] > RANK[mine]
  }).map(m => m.label)
}
