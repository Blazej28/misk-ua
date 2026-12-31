import { NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, strongestMembership, type CompanyAccess } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView, effectivePermissions, isOwnOnlyRole } from '@/lib/team'
import { MT } from './texts'

/**
 * Adres MiSK firmy (…@pl.misk.work) jako skrzynka w Poczcie. To nie jest IMAP: pokazujemy maile, które
 * MiSK już przyjął na adres firmy do dokumentów (email_inbound_log), z plikami i statusem obróbki.
 *
 * Kto widzi: domyślnie te same osoby co „Ostatnie maile” w Moich dokumentach (dostęp do Dokumentów).
 * Właściciel firmy może to zmienić per osoba (mail_misk_inbox_access.allowed true/false) – wtedy ustawienie
 * działa wszędzie, gdzie widać maile z adresu firmy (Poczta i lista „Ostatnie maile”).
 */
const MANAGE_ROLES = ['company_owner']

/** granted = Właściciel nadał tej osobie dostęp ręcznie (może wtedy też odpowiadać, nawet bez uprawnień do Dokumentów). */
type Guard =
  | { error: NextResponse; access?: undefined }
  | { error?: undefined; access: CompanyAccess; canManage: boolean; granted: boolean }

const db = () => createServiceRoleClient()

/** Ręczne ustawienie dostępu osoby: true / false, null = domyślnie wg roli. Brak tabeli = domyślnie. */
async function override(companyId: string, userId: string): Promise<boolean | null> {
  const { data, error } = await db()
    .from('mail_misk_inbox_access')
    .select('allowed')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .maybeSingle()
  if (error || !data) return null
  return !!data.allowed
}

/**
 * Dostęp do maili z adresu MiSK firmy (Poczta i „Ostatnie maile”). Właściciel i superadmin zawsze.
 * `write: true` w trasach zmieniających dane: „Tylko podgląd” i zawieszone biuro mogą maile tylko czytać.
 */
export async function requireMiskInbox(
  companyId: string | null | undefined,
  opts: { write?: boolean } = {},
): Promise<Guard> {
  // ownOnly: true – Pracownika też wpuszczamy dalej, jeśli Właściciel nadał mu dostęp
  const g = await requireCompanyAccess(companyId, { ownOnly: true, write: opts.write })
  if (g.error) return { error: g.error }
  const a = g.access
  const roles = a.roles ?? (a.role ? [a.role] : [])
  const canManage = a.isSuperAdmin || roles.some(r => MANAGE_ROLES.includes(r))
  if (canManage) return { access: a, canManage, granted: true }
  const o = await override(companyId!, a.user.id)
  if (o === true) return { access: a, canManage, granted: true }
  if (o === false) return { error: jsonError(403, MT.miskNoAccess) }
  const d = await requireCompanyAccess(companyId, { view: 'documents', write: opts.write })
  if (d.error) return { error: d.error }
  return { access: d.access, canManage, granted: false }
}

export interface MiskInboxPerson {
  user_id: string
  name: string
  email: string
  role: string
  /** Właściciel – zawsze ma dostęp, bez przełącznika. */
  fixed: boolean
  /** Dostęp wg roli, gdy Właściciel nic nie zmienił. */
  byDefault: boolean
  allowed: boolean
  custom: boolean
}

/** Osoby firmy z informacją, czy widzą maile z adresu MiSK (dla okna „Kto ma dostęp”). */
export async function miskInboxPeople(companyId: string): Promise<MiskInboxPerson[]> {
  const { data: cu } = await db().from('company_users').select('user_id, role, permissions').eq('company_id', companyId)
  const byUser = new Map<string, { role: string; permissions: string[] | null }[]>()
  for (const r of cu ?? []) {
    const id = String(r.user_id)
    byUser.set(id, [
      ...(byUser.get(id) ?? []),
      { role: String(r.role), permissions: (r.permissions as string[] | null) ?? null },
    ])
  }
  const ids = [...byUser.keys()]
  if (!ids.length) return []
  const [{ data: users }, { data: ov }] = await Promise.all([
    db().from('users').select('id, name, email').in('id', ids),
    db().from('mail_misk_inbox_access').select('user_id, allowed').eq('company_id', companyId),
  ])
  const overrides = new Map((ov ?? []).map(r => [String(r.user_id), !!r.allowed]))
  return (users ?? [])
    .map(u => {
      const id = String(u.id)
      const rows = byUser.get(id) ?? []
      const m = strongestMembership(rows)!
      const fixed = rows.some(r => MANAGE_ROLES.includes(r.role))
      const byDefault =
        fixed || (!isOwnOnlyRole(m.role) && canView(m.role, effectivePermissions(m.role, m.permissions), 'documents'))
      const o = overrides.get(id)
      return {
        user_id: id,
        name: String(u.name ?? u.email ?? ''),
        email: String(u.email ?? ''),
        role: m.role,
        fixed,
        byDefault,
        allowed: fixed ? true : (o ?? byDefault),
        custom: !fixed && o !== undefined,
      }
    })
    .filter(p => p.name || p.email)
    .sort((a, b) => Number(b.fixed) - Number(a.fixed) || a.name.localeCompare(b.name))
}

/** Zapis dostępu (tylko osoby tej firmy, bez Właściciela). allowed null = wróć do ustawienia wg roli. */
export async function setMiskInboxAccess(
  companyId: string,
  by: string,
  changes: { userId: string; allowed: boolean | null }[],
): Promise<void> {
  const people = new Map((await miskInboxPeople(companyId)).map(p => [p.user_id, p]))
  for (const c of changes.slice(0, 200)) {
    const p = people.get(c.userId)
    if (!p || p.fixed) continue
    // Ustawienie równe domyślnemu nie jest zapisywane – gdy zmieni się rola, zadziała nowa rola
    if (c.allowed === null || c.allowed === p.byDefault) {
      await db().from('mail_misk_inbox_access').delete().eq('company_id', companyId).eq('user_id', c.userId)
    } else {
      const { error } = await db().from('mail_misk_inbox_access').upsert(
        {
          company_id: companyId,
          user_id: c.userId,
          allowed: c.allowed,
          set_by: by,
          set_at: new Date().toISOString(),
        },
        { onConflict: 'company_id,user_id' },
      )
      if (error) throw new Error(error.message)
    }
  }
}
