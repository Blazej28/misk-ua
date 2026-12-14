/**
 * Własne role firmy (Dostępy firmy → „Role w firmie”): nazwa wymyślona przez Właściciela / Administratora
 * (np. „Kierownik robót”), rola bazowa i zestaw uprawnień + poziomów modułów. Osoba z własną rolą ma w
 * company_users zwykłą rolę bazową i zapisane uprawnienia (cała reszta programu działa bez zmian) oraz
 * custom_role_id – po zmianie roli wszyscy z nią dostają nowy zestaw. Plik bez zależności serwerowych.
 */
import { accessToSave, type TeamRole } from '@/lib/team'

/** Role, na których można oprzeć własną rolę (bez Właściciela i Księgowej – ci mają osobne zasady). */
export const CUSTOM_ROLE_BASES = ['company_admin', 'hr', 'invoicer', 'viewer', 'employee'] as const
export type CustomRoleBase = (typeof CUSTOM_ROLE_BASES)[number]

export interface CustomRole {
  id: string
  name: string
  description: string | null
  base_role: CustomRoleBase
  /** Uprawnienia i wpisy module:<klucz>:<poziom> – w tym samym formacie co company_users.permissions. */
  access: string[]
}

export const CUSTOM_ROLE_NAME_MAX = 60
export const CUSTOM_ROLE_DESC_MAX = 300

export function isCustomRoleBase(v: unknown): v is CustomRoleBase {
  return typeof v === 'string' && (CUSTOM_ROLE_BASES as readonly string[]).includes(v)
}

/** Sprawdza i porządkuje dane roli z formularza. Zwraca błąd (klucz tekstu) albo gotowe pola. */
export function cleanCustomRoleInput(
  body: unknown,
):
  | { ok: true; value: { name: string; description: string | null; base_role: CustomRoleBase; access: string[] } }
  | { ok: false; error: 'name' | 'base' } {
  const b = (body ?? {}) as Record<string, unknown>
  const name = typeof b.name === 'string' ? b.name.replace(/\s+/g, ' ').trim() : ''
  if (!name || name.length > CUSTOM_ROLE_NAME_MAX) return { ok: false, error: 'name' }
  if (!isCustomRoleBase(b.base_role)) return { ok: false, error: 'base' }
  const desc = typeof b.description === 'string' ? b.description.trim().slice(0, CUSTOM_ROLE_DESC_MAX) : ''
  return {
    ok: true,
    value: { name, description: desc || null, base_role: b.base_role, access: accessToSave(b.base_role, b.access) },
  }
}

/** Rola i uprawnienia do zapisania osobie z tą własną rolą. */
export function customRoleGrant(role: Pick<CustomRole, 'base_role' | 'access'>): {
  role: TeamRole
  permissions: string[]
} {
  return { role: role.base_role, permissions: accessToSave(role.base_role, role.access) }
}

/** Czy zapisany dostęp osoby jest dokładnie taki, jak w jej własnej roli (inaczej rola się „odpina”). */
export function sameAccess(a: readonly string[] | null | undefined, b: readonly string[] | null | undefined): boolean {
  const x = [...new Set(a ?? [])].sort()
  const y = [...new Set(b ?? [])].sort()
  return x.length === y.length && x.every((v, i) => v === y[i])
}
