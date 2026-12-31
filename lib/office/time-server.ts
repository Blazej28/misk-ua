import { createServiceRoleClient } from '@/lib/supabase/server'
import type { SessionUser } from '@/lib/session'
import { canSeeOfficeProfit } from '@/lib/office/time-core'
import { accountantRoleOf, resolveOfficeCompany, type Membership } from '@/lib/office/office-company-core'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/**
 * Czy osoba jest właścicielem / administratorem biura dla swoich klientów.
 * Zwykła księgowa jest pracownikiem biura, gdy w którejś z jej firm jest też administrator biura
 * (rola globalna „Administrator biura” albo taka rola w firmie).
 */
export async function isOfficeOwner(
  user: SessionUser,
  scope: string[] | null,
  memberships?: Membership[],
  officeId?: string | null,
): Promise<boolean> {
  if (user.role === 'super_admin' || user.role === 'accountant_admin') return true
  // Właściciel / Administrator firmy biura prowadzi biuro
  if (
    officeId &&
    memberships?.some(m => m.company_id === officeId && (m.role === 'company_owner' || m.role === 'company_admin'))
  )
    return true
  // Rola konta bywa „client” u księgowej z rolą Księgowa w firmach (BUG-003) – liczy się rola w firmach
  const role = user.role === 'accountant' ? 'accountant' : memberships ? accountantRoleOf(memberships) : null
  if (role === 'accountant_admin') return true
  if (role !== 'accountant') return false
  const ids = scope ?? []
  // Właściciel/Administrator klienta, który dodał sobie rolę Księgowa, nie prowadzi biura dla tej firmy –
  // nie widzi czasu pracy ani kosztu godziny pracowników biura
  const owned = new Set(
    (memberships ?? []).filter(m => m.role === 'company_owner' || m.role === 'company_admin').map(m => m.company_id),
  )
  if (ids.length && ids.every(id => owned.has(id))) return false
  if (!ids.length) return true
  const supabase = createServiceRoleClient()
  const { data, error } = await rowsIn(ids, part =>
    supabase
      .from('company_users')
      .select('user_id, role, users:user_id (role)')
      .in('company_id', part)
      .in('role', ['accountant', 'accountant_admin'])
      .neq('user_id', user.id),
  )
  // Nie wiadomo, kto jest szefem biura: koszt godziny i zysk zostają ukryte
  if (error) return false
  const above = ((data ?? []) as unknown as { role: string; users: { role: string } | null }[]).some(
    r => r.role === 'accountant_admin' || r.users?.role === 'accountant_admin',
  )
  return canSeeOfficeProfit(role, above)
}

/** Przynależność osoby do firm (bez usuniętych). Błąd bazy = pusta lista; gdy to różnica, użyj userMembershipsStrict. */
export async function userMemberships(userId: string): Promise<{ company_id: string; role: string }[]> {
  return userMembershipsStrict(userId).catch(() => [])
}

/** Jak userMemberships, ale błąd bazy to błąd, a nie „osoba nie ma żadnej firmy”. */
export async function userMembershipsStrict(userId: string): Promise<{ company_id: string; role: string }[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await allRows(
    supabase
      .from('company_users')
      .select('company_id, role, companies!inner(deleted_at)')
      .eq('user_id', userId)
      .is('companies.deleted_at', null),
  )
  if (error) throw new Error(error.message)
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

/**
 * Osoby innego biura przy wspólnym kliencie (D2-13): Właściciel / Administrator firmy, która nie jest ani tym biurem,
 * ani jego klientem (czyli prowadzi własne biuro albo firmę). Ich czasu i kosztu godziny raport biura nie pokazuje.
 * Zostają: ta osoba, członkowie firmy biura i osoby, którym biuro ustawiło koszt godziny.
 */
export async function otherOfficeUsers(
  office: string | null,
  userId: string,
  clientIds: string[],
  candidates: string[],
): Promise<Set<string>> {
  const others = candidates.filter(id => id !== userId)
  if (!others.length) return new Set()
  const db = createServiceRoleClient()
  const [owners, team, rated] = await Promise.all([
    db
      .from('company_users')
      .select('user_id, company_id')
      .in('user_id', others)
      .in('role', ['company_owner', 'company_admin'])
      .limit(1000),
    office
      ? db.from('company_users').select('user_id').eq('company_id', office).in('user_id', others).limit(1000)
      : Promise.resolve({ data: [] as { user_id: string }[] }),
    db
      .from('office_staff_rates')
      .select('user_id')
      .in('office_key', [office ?? `user:${userId}`, `user:${userId}`])
      .in('user_id', others)
      .limit(1000),
  ])
  // Bez tych list nie wiadomo, kto jest z innego biura – lepszy błąd niż pokazanie cudzych danych
  const failed = owners.error ?? ('error' in team ? team.error : null) ?? rated.error
  if (failed) throw new Error(failed.message)
  const ours = new Set([
    ...((team.data ?? []) as { user_id: string }[]).map(r => r.user_id),
    ...((rated.data ?? []) as { user_id: string }[]).map(r => r.user_id),
  ])
  const clients = new Set(clientIds)
  const out = new Set<string>()
  for (const r of (owners.data ?? []) as { user_id: string; company_id: string }[])
    if (r.company_id !== office && !clients.has(r.company_id) && !ours.has(r.user_id)) out.add(r.user_id)
  return out
}

/** Które z podanych osób są Właścicielem albo Administratorem w którejś z firm. */
export async function ownersAmong(companyIds: string[], userIds: string[]): Promise<string[]> {
  const { data, error } = await allRows<{ user_id: string }>(
    createServiceRoleClient()
      .from('company_users')
      .select('user_id')
      .in('company_id', companyIds)
      .in('user_id', userIds)
      .in('role', ['company_owner', 'company_admin']),
  )
  if (error) throw new Error(error.message)
  return (data ?? []).map(r => r.user_id)
}
