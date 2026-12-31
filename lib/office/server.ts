import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView, effectivePermissions, type ViewArea } from '@/lib/team'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/** Firmy panelu biura (scope = null: wszystkie, superadmin, bez firm demo). Bez usuniętych. */
export interface OfficeCompany {
  id: string
  name: string
  nip: string | null
  legal_form: string | null
  tax_form: string | null
  vat_payer: boolean | null
}

export async function officeCompanies(scope: string[] | null): Promise<OfficeCompany[]> {
  const supabase = createServiceRoleClient()
  const base = () =>
    supabase.from('companies').select('id, name, nip, legal_form, tax_form, vat_payer').is('deleted_at', null)
  // Firmy demo tylko na liście własnych firm (demo biura rachunkowego); superadmin ich nie widzi.
  // Lista id porcjami: od ok. 500 klientów adres zapytania jest za długi i biuro widziało pustą listę.
  const { data, error } = scope
    ? await rowsIn(scope, part => base().in('id', part))
    : await allRows(base().eq('is_demo', false))
  if (error) throw new Error(error.message)
  return ((data ?? []) as OfficeCompany[]).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

export const inScope = (scope: string[] | null, companyId: string | null | undefined) =>
  !!companyId && (scope === null || scope.includes(companyId))

/** Osoby biura (księgowe i kadrowe) w firmach panelu: do wyboru opiekuna. */
export async function officeStaff(companyIds: string[]) {
  if (!companyIds.length) return []
  const supabase = createServiceRoleClient()
  const { data, error } = await rowsIn(companyIds, part =>
    supabase
      .from('company_users')
      .select('user_id, role, users:user_id (id, name, email, role)')
      .in('company_id', part)
      .in('role', ['accountant', 'accountant_admin', 'hr']),
  )
  if (error) throw new Error(error.message)
  const out = new Map<string, { id: string; name: string; roles: string[] }>()
  for (const r of (data ?? []) as unknown as {
    user_id: string
    role: string
    users: { id: string; name: string | null; email: string | null } | null
  }[]) {
    if (!r.users) continue
    const cur = out.get(r.user_id) ?? { id: r.user_id, name: r.users.name || r.users.email || 'Bez nazwy', roles: [] }
    if (!cur.roles.includes(r.role)) cur.roles.push(r.role)
    out.set(r.user_id, cur)
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
}

/** Księgowe firmy (do powiadomień od klienta). */
export async function companyAccountantIds(companyId: string): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const [{ data }, { data: settings }] = await Promise.all([
    supabase
      .from('company_users')
      .select('user_id')
      .eq('company_id', companyId)
      .in('role', ['accountant', 'accountant_admin']),
    supabase.from('office_client_settings').select('accountant_user_id').eq('company_id', companyId),
  ])
  // Gdy klient ma opiekuna księgowego, powiadomienie idzie do niego, w przeciwnym razie do wszystkich księgowych firmy
  // (dwa biura: do opiekuna z każdego biura, które go wybrało)
  const all = [...new Set((data ?? []).map(r => r.user_id as string))]
  const owners = all.filter(id => (settings ?? []).some(s => s.accountant_user_id === id))
  return owners.length ? owners : all
}

/** Powiadomienie dla biura (dzwonek księgowej), przypisane do konkretnych osób, żeby klient go nie widział. */
export async function notifyOffice(
  companyId: string,
  n: { title: string; body: string; type: string; metadata?: Record<string, unknown> },
) {
  const ids = await companyAccountantIds(companyId)
  if (!ids.length) return 0
  const supabase = createServiceRoleClient()
  const rows = ids.map(uid => ({
    company_id: companyId,
    title: n.title,
    body: n.body,
    type: n.type,
    status: 'unread',
    assigned_to: uid,
    metadata: n.metadata ?? {},
  }))
  const { error } = await supabase.from('client_notifications').insert(rows)
  if (error) await supabase.from('client_notifications').insert(rows.map(r => ({ ...r, type: 'system' })))
  return ids.length
}

/** Adresy e-mail osób klienta z dostępem do danego obszaru (bez księgowych biura). */
export async function clientEmails(companyId: string, area: ViewArea): Promise<string[]> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('role, permissions, users:user_id (email)')
    .eq('company_id', companyId)
  const emails = new Set<string>()
  for (const r of (data ?? []) as unknown as {
    role: string
    permissions: string[] | null
    users: { email: string } | null
  }[]) {
    if (!r.users?.email || r.role === 'accountant' || r.role === 'accountant_admin') continue
    if (canView(r.role, effectivePermissions(r.role, r.permissions), area)) emails.add(r.users.email)
  }
  return [...emails]
}
