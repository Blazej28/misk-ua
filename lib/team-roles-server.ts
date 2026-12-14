/**
 * Własne role firmy – odczyt i zapis (serwer). Przed migracją (brak tabeli / kolumny custom_role_id)
 * wszystko działa jak dotąd: lista ról jest pusta, a zapis osób idzie bez custom_role_id.
 */
import { createServiceRoleClient } from '@/lib/supabase/server'
import { customRoleGrant, sameAccess, type CustomRole } from '@/lib/team-roles'

type DbError = { message?: string; code?: string } | null

/** Brak tabeli company_custom_roles albo kolumny custom_role_id (migracja jeszcze nie weszła). */
export function missingCustomRoles(e: DbError): boolean {
  if (!e) return false
  return (
    e.code === '42P01' ||
    e.code === '42703' ||
    e.code === 'PGRST204' ||
    e.code === 'PGRST205' ||
    /company_custom_roles|custom_role_id/.test(e.message ?? '')
  )
}

const COLS = 'id, name, description, base_role, access'

export async function listCustomRoles(companyId: string): Promise<CustomRole[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_custom_roles')
    .select(COLS)
    .eq('company_id', companyId)
    .order('name', { ascending: true })
  if (error) {
    if (!missingCustomRoles(error)) console.error('[team-roles] lista:', error.message)
    return []
  }
  return (data ?? []).map(r => ({ ...(r as CustomRole), access: (r as CustomRole).access ?? [] }))
}

export async function getCustomRole(companyId: string, id: unknown): Promise<CustomRole | null> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_custom_roles')
    .select(COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? { ...(data as CustomRole), access: (data as CustomRole).access ?? [] } : null
}

/** custom_role_id osób firmy (member id → role id); pusta mapa przed migracją. */
export async function memberCustomRoles(companyId: string): Promise<Map<string, string>> {
  try {
    const { data, error } = await createServiceRoleClient()
      .from('company_users')
      .select('id, custom_role_id')
      .eq('company_id', companyId)
    if (error) return new Map()
    const rows = (data ?? []) as { id: string; custom_role_id?: string | null }[]
    return new Map(rows.filter(r => r.custom_role_id).map(r => [r.id, r.custom_role_id as string]))
  } catch {
    return new Map()
  }
}

/** Własna rola zaproszenia (albo null). */
export async function invitationCustomRole(invitationId: string, companyId: string): Promise<CustomRole | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_invitations')
    .select('custom_role_id')
    .eq('id', invitationId)
    .maybeSingle()
  if (error || !data?.custom_role_id) return null
  return getCustomRole(companyId, data.custom_role_id)
}

/**
 * Ustawia osobie (company_users.id) własną rolę albo ją odpina (null). Przed migracją nic nie robi.
 */
export async function setMemberCustomRole(memberId: string, roleId: string | null): Promise<void> {
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('company_users').update({ custom_role_id: roleId }).eq('id', memberId)
  if (error && !missingCustomRoles(error)) console.error('[team-roles] przypisanie:', error.message)
}

/**
 * Po zmianie własnej roli: wszyscy z nią dostają nową rolę bazową i uprawnienia.
 * Właściciela rola nigdy nie zmienia (nie może mieć własnej roli). Zwraca listę zmienionych osób.
 */
export async function applyCustomRole(
  companyId: string,
  role: CustomRole,
): Promise<{ id: string; user_id: string; role: string; permissions: string[] | null }[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('id, user_id, role, permissions')
    .eq('company_id', companyId)
    .eq('custom_role_id', role.id)
    .neq('role', 'company_owner')
  const rows = (data ?? []) as { id: string; user_id: string; role: string; permissions: string[] | null }[]
  if (rows.length === 0) return []
  const grant = customRoleGrant(role)
  await supabase
    .from('company_users')
    .update({ role: grant.role, permissions: grant.permissions })
    .in(
      'id',
      rows.map(r => r.id),
    )
  return rows
}

/** Zaproszenie z własną rolą (zapisane po utworzeniu zaproszenia). */
export async function setInvitationCustomRole(invitationId: string, roleId: string): Promise<void> {
  const { error } = await createServiceRoleClient()
    .from('company_invitations')
    .update({ custom_role_id: roleId })
    .eq('id', invitationId)
  if (error && !missingCustomRoles(error)) console.error('[team-roles] zaproszenie:', error.message)
}

/**
 * Po zmianie uprawnień osoby (PATCH /api/team/members/[id]):
 * - wybrana własna rola → zapisuje ją,
 * - custom_role_id: null albo rola Właściciel → odpina,
 * - brak pola (np. kratka w „Kto ma jaki dostęp”) → rola zostaje, jeśli dostęp nadal jest taki jak w roli.
 */
export async function syncMemberCustomRole(
  memberId: string,
  companyId: string,
  requested: unknown,
  picked: CustomRole | null,
  role: string,
  permissions: string[] | null,
): Promise<void> {
  try {
    await syncInner(memberId, companyId, requested, picked, role, permissions)
  } catch (e) {
    console.error('[team-roles] synchronizacja roli:', (e as Error).message)
  }
}

async function syncInner(
  memberId: string,
  companyId: string,
  requested: unknown,
  picked: CustomRole | null,
  role: string,
  permissions: string[] | null,
): Promise<void> {
  if (picked) return setMemberCustomRole(memberId, picked.id)
  if (requested === null || role === 'company_owner') {
    if ((await memberCustomRoles(companyId)).has(memberId)) await setMemberCustomRole(memberId, null)
    return
  }
  const current = (await memberCustomRoles(companyId)).get(memberId)
  if (!current) return
  const cr = await getCustomRole(companyId, current)
  if (!cr) return
  const g = customRoleGrant(cr)
  if (g.role !== role || !sameAccess(g.permissions, permissions)) await setMemberCustomRole(memberId, null)
}
