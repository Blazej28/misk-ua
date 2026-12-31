import { createServiceRoleClient } from '@/lib/supabase/server'
import { appUrl, trySendEmail } from '@/lib/team-server'
import { ownersOf } from '@/lib/join-request'
import { sendPushToUser } from '@/lib/push/send'
import { withCompany } from '@/lib/company-link'
import { SHARE_TEXTS as T } from '@/lib/accountant-share-texts'

/**
 * Udostępnianie firmy przez księgową (migracja 196):
 * - główna księgowa = wiersz company_users z rolą accountant i shared_by IS NULL (zaprosił ją właściciel/administrator
 *   albo zatwierdził jej prośbę); tylko ona może dać dostęp innym księgowym,
 * - księgowa, której udostępniono dostęp: shared_by = id głównej księgowej, share_status 'pending' → 'confirmed'
 *   po „Potwierdź” właściciela; „Cofnij dostęp” usuwa wiersz,
 * - zaproszenie wysłane przez księgową: company_invitations.shared_by = id głównej księgowej.
 * Dostęp działa od razu po przyjęciu zaproszenia; właściciel dostaje informację i może go potwierdzić albo cofnąć.
 */

export const OWNER_SHARE_LINK = '/client/my-accountants?tab=ksiegowe'

/** Czy błąd bazy oznacza brak kolumn z migracji 196 (kod działa też przed jej uruchomieniem). */
export function missingShareColumns(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false
  return err.code === '42703' || err.code === 'PGRST204' || /shared_by|share_status/.test(err.message ?? '')
}

export interface AccountantRow {
  id: string
  role: string
  permissions: string[] | null
  shared_by: string | null
}

/** Wiersz księgowej tej osoby w firmie (null, gdy nie jest tu księgową). */
export async function accountantRowOf(companyId: string, userId: string): Promise<AccountantRow | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('company_users')
    .select('id, role, permissions, shared_by')
    .eq('company_id', companyId)
    .eq('user_id', userId)
    .eq('role', 'accountant')
    .limit(1)
  if (error && missingShareColumns(error)) {
    const { data: old } = await supabase
      .from('company_users')
      .select('id, role, permissions')
      .eq('company_id', companyId)
      .eq('user_id', userId)
      .eq('role', 'accountant')
      .limit(1)
    const r = old?.[0]
    return r ? { ...(r as Omit<AccountantRow, 'shared_by'>), shared_by: null } : null
  }
  return (data?.[0] as AccountantRow | undefined) ?? null
}

/** Powiadomienie właściciela: dzwonek w aplikacji, e-mail i push. */
export async function notifyOwnersAboutShare(
  company: { id: string; name: string },
  title: string,
  body: string,
  push: string,
  withEmail: boolean,
) {
  const supabase = createServiceRoleClient()
  const owners = await ownersOf(company.id)
  const { error } = await supabase.from('client_notifications').insert({
    company_id: company.id,
    title,
    body,
    type: 'system',
    status: 'unread',
    metadata: { kind: 'accountant_share', link: OWNER_SHARE_LINK },
  })
  if (error) console.error('[accountant-share] dzwonek:', error.message)
  const url = withCompany(`${appUrl()}${OWNER_SHARE_LINK}`, company.id)
  if (withEmail) {
    const emails = [...new Set(owners.map(o => o.email).filter((e): e is string => !!e))]
    await trySendEmail(emails, title, body, { label: T.ownerButton, url })
  }
  await Promise.all(
    owners.map(o =>
      sendPushToUser(o.id, {
        title,
        body: push,
        url: OWNER_SHARE_LINK,
        companyId: company.id,
        tag: 'accountant-share',
      }).catch(() => 0),
    ),
  )
}

/** Po przyjęciu zaproszenia od księgowej: informacja dla właściciela (bez e-maila – e-mail poszedł przy udostępnieniu). */
export async function notifyOwnersAboutJoinedShare(
  companyId: string,
  sharerId: string,
  joined: { name: string; email: string },
) {
  const supabase = createServiceRoleClient()
  const [{ data: company }, { data: sharer }] = await Promise.all([
    supabase.from('companies').select('id, name').eq('id', companyId).maybeSingle(),
    supabase.from('users').select('name').eq('id', sharerId).maybeSingle(),
  ])
  if (!company) return
  const sharerName = (sharer?.name as string | undefined) ?? ''
  await notifyOwnersAboutShare(
    { id: company.id as string, name: company.name as string },
    T.joinedTitle(joined.name),
    T.joinedBody(joined.name, joined.email, sharerName, company.name as string),
    T.joinedTitle(joined.name),
    false,
  )
}

/**
 * Odebranie dostępu głównej księgowej odbiera go też księgowym, którym go udostępniła,
 * i anuluje jej oczekujące zaproszenia w tej firmie.
 */
export async function removeSharedByAccountant(companyId: string, sharerId: string, actorId: string) {
  const supabase = createServiceRoleClient()
  const { data: gone, error } = await supabase
    .from('company_users')
    .delete()
    .eq('company_id', companyId)
    .eq('shared_by', sharerId)
    .select('id, user_id, role, permissions')
  if (error && !missingShareColumns(error)) console.error('[accountant-share] kaskada:', error.message)
  const { logAccessEvent, personOf } = await import('@/lib/access-history')
  for (const g of (gone ?? []) as { id: string; user_id: string; role: string; permissions: string[] | null }[]) {
    await logAccessEvent({
      companyId,
      action: 'removed',
      actor: { id: actorId },
      target: await personOf(g.user_id),
      role: g.role,
      permissions: g.permissions,
      details: { member_id: g.id, shared_by: sharerId, cascade: true },
    })
  }
  const { error: e2 } = await supabase
    .from('company_invitations')
    .update({ status: 'revoked', decided_by: actorId, decided_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('shared_by', sharerId)
    .eq('status', 'pending')
  if (e2 && !missingShareColumns(e2)) console.error('[accountant-share] zaproszenia:', e2.message)
}
