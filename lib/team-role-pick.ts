/**
 * Jedno pole „Rola” w oknie zaproszenia i „Zmień uprawnienia” (Dostępy firmy): role programu, role firmy
 * i gotowe stanowiska branży na jednej liście. Wybór zawsze ustawia cały zestaw (rola bazowa, uprawnienia,
 * moduły), więc nie da się zostawić stanowiska z uprawnieniami innej roli. Plik bez zależności serwerowych.
 */
import {
  DEFAULT_PERMISSIONS,
  cleanPermissions,
  isTeamRole,
  moduleLevels,
  type ModuleLevel,
  type Permission,
  type TeamRole,
} from '@/lib/team'
import type { ModuleKey } from '@/lib/modules'
import type { RoleTemplate } from '@/lib/team-role-templates'
import type { CustomRole } from '@/lib/team-roles'

export interface RolePick {
  role: TeamRole
  permissions: Permission[]
  modules?: Partial<Record<ModuleKey, ModuleLevel>>
  customRoleId?: string | null
  template?: RoleTemplate | null
}

type FirmRole = Pick<CustomRole, 'id' | 'base_role' | 'access'>

/** Wartość pozycji na liście: „role:…” (rola programu), „firm:…” (rola firmy), „tpl:…” (gotowe stanowisko). */
export function rolePickValue(p: Pick<RolePick, 'role' | 'customRoleId' | 'template'>): string {
  if (p.customRoleId) return `firm:${p.customRoleId}`
  if (p.template) return `tpl:${p.template.key}`
  return `role:${p.role}`
}

/** Pełny zestaw po wybraniu pozycji z listy; null, gdy takiej pozycji nie ma. */
export function applyRolePick(value: string, customRoles: FirmRole[], templates: RoleTemplate[]): RolePick | null {
  const at = value.indexOf(':')
  const kind = value.slice(0, at)
  const key = value.slice(at + 1)
  if (kind === 'role' && isTeamRole(key))
    return { role: key, permissions: [...DEFAULT_PERMISSIONS[key]], modules: {}, customRoleId: null, template: null }
  if (kind === 'firm') {
    const c = customRoles.find(x => x.id === key)
    if (!c) return null
    return {
      role: c.base_role,
      permissions: cleanPermissions(c.access),
      modules: moduleLevels(c.base_role, c.access),
      customRoleId: c.id,
      template: null,
    }
  }
  if (kind === 'tpl') {
    const t = templates.find(x => x.key === key)
    if (!t) return null
    return {
      role: t.base_role,
      permissions: [...t.permissions],
      modules: t.base_role === 'employee' ? {} : { ...(t.modules ?? {}) },
      customRoleId: null,
      template: t,
    }
  }
  return null
}
