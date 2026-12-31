import { createServiceRoleClient } from '@/lib/supabase/server'
import { exactIds, mailLevel, type MailboxGrant, type MailLevel, type TeamMailbox } from './team-access-core'
import { companyUserIds, listMailAccounts, MAX_MAIL_MEMBERS } from './accounts'
import { TMT } from './team-access-texts'
import { MailError } from './types'

/**
 * Skrzynki e-mail w Dostępach firmy: kto z firmy widzi którą skrzynkę i z jakim prawem (podgląd / pełny).
 * To ten sam zapis co „Kto jeszcze widzi tę skrzynkę” w Poczcie (mail_account_members). Dostęp do skrzynki zmienia
 * wyłącznie osoba, która ją podłączyła – także Właściciel firmy nie nadaje sobie ani innym cudzej poczty.
 */

const db = () => createServiceRoleClient()
type DbError = { message?: string } | null
const must = (e: DbError) => {
  if (e) throw new MailError(e.message ?? '', 500)
}

interface ShareRow {
  account_id: string
  user_id: string
  read_only: boolean | null
}

async function shareRows(accountIds: string[]): Promise<ShareRow[]> {
  if (!accountIds.length) return []
  const { data, error } = await db()
    .from('mail_account_members')
    .select('account_id, user_id, read_only')
    .in('account_id', accountIds)
  must(error)
  return (data ?? []) as ShareRow[]
}

/** Skrzynki firmy widoczne w Dostępach: własne skrzynki osoby w tej firmie i cudze, które ktoś już tu udostępnił. */
export async function teamMailboxes(companyId: string, actorId: string): Promise<TeamMailbox[]> {
  const inCompany = await companyUserIds(companyId)
  // Superadmin w cudzej firmie nie dostaje na liście własnych skrzynek
  const mine = inCompany.has(actorId)
    ? (await listMailAccounts(actorId, 'company', companyId)).filter(a => a.role === 'owner' && !a.is_private)
    : []
  const { data: here, error } = await db()
    .from('mail_accounts')
    .select('id, user_id, email, label')
    .eq('company_id', companyId)
    .eq('is_private', false)
  must(error)
  const mineIds = new Set(mine.map(a => a.id))
  const others = (here ?? []).filter(a => a.user_id !== actorId && inCompany.has(String(a.user_id)))
  const rows = await shareRows([...mineIds, ...others.map(a => String(a.id))])

  // Skrzynkę udostępnia się osobom jednej firmy naraz: przy innej firmie pokazujemy, w której
  const otherCompanies = exactIds(mine.map(a => a.company_id).filter((id): id is string => !!id && id !== companyId))
  const [{ data: companies }, { data: owners }] = await Promise.all([
    otherCompanies.length
      ? db().from('companies').select('id, name').in('id', otherCompanies)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    others.length
      ? db()
          .from('users')
          .select('id, name, email')
          .in('id', exactIds(others.map(a => String(a.user_id))))
      : Promise.resolve({ data: [] as { id: string; name: string; email: string }[] }),
  ])
  const companyName = new Map((companies ?? []).map(c => [String(c.id), String(c.name)]))
  const ownerName = new Map((owners ?? []).map(u => [String(u.id), String(u.name || u.email || '')]))
  const membersOf = (id: string) =>
    rows
      .filter(r => r.account_id === id && inCompany.has(String(r.user_id)))
      .map(r => ({ user_id: String(r.user_id), level: mailLevel(r) }))

  return [
    ...mine.map(a => {
      const elsewhere = !!a.company_id && a.company_id !== companyId && rows.some(r => r.account_id === a.id)
      return {
        id: a.id,
        email: a.email,
        label: a.label,
        owner_id: actorId,
        owner_name: null,
        mine: true,
        elsewhere: elsewhere ? (companyName.get(a.company_id!) ?? '') : null,
        members: elsewhere ? [] : membersOf(a.id),
      }
    }),
    ...others
      .map(a => ({
        id: String(a.id),
        email: String(a.email),
        label: (a.label as string | null) ?? null,
        owner_id: String(a.user_id),
        owner_name: ownerName.get(String(a.user_id)) ?? '',
        mine: false,
        elsewhere: null,
        members: membersOf(String(a.id)),
      }))
      // Cudza skrzynka, której nikomu tu nie udostępniono, to prywatna sprawa jej właściciela
      .filter(a => a.members.length > 0),
  ]
}

/** Skrzynki z żądania, które osoba może udostępnić w tej firmie. Rzuca błąd przy cudzej albo zajętej skrzynce. */
export async function checkMailGrants(
  actorId: string,
  companyId: string,
  grants: MailboxGrant[],
): Promise<{ id: string; email: string; level: MailLevel; members: TeamMailbox['members'] }[]> {
  if (!grants.length) return []
  const boxes = new Map((await teamMailboxes(companyId, actorId)).map(b => [b.id, b]))
  return grants.map(g => {
    const b = boxes.get(g.id)
    if (!b?.mine) throw new MailError(TMT.errNotMine, 403)
    if (b.elsewhere !== null) throw new MailError(TMT.errElsewhere, 409)
    return { id: b.id, email: b.email, level: g.level, members: b.members }
  })
}

/** Nadaje osobie dostęp do skrzynki w firmie (bez ruszania pozostałych osób). */
async function grant(accountId: string, ownerId: string, companyId: string, userId: string, readOnly: boolean) {
  const { error } = await db()
    .from('mail_account_members')
    .upsert(
      { account_id: accountId, user_id: userId, read_only: readOnly, added_by: ownerId },
      { onConflict: 'account_id,user_id' },
    )
  must(error)
  const { error: e2 } = await db()
    .from('mail_accounts')
    .update({ company_id: companyId, updated_at: new Date().toISOString() })
    .eq('id', accountId)
    .eq('user_id', ownerId)
  must(e2)
}

/** Zmienia dostęp jednej osoby do skrzynek zalogowanej osoby. Zwraca tylko faktyczne zmiany (do Historii dostępów). */
export async function setMemberMailboxes(
  actorId: string,
  companyId: string,
  userId: string,
  grants: MailboxGrant[],
): Promise<{ email: string; from: MailLevel; to: MailLevel }[]> {
  if (userId === actorId || !(await companyUserIds(companyId)).has(userId)) throw new MailError(TMT.errNotMember, 404)
  const checked = await checkMailGrants(actorId, companyId, grants)
  const changes: { email: string; from: MailLevel; to: MailLevel }[] = []
  for (const g of checked) {
    const from = g.members.find(m => m.user_id === userId)?.level ?? 'none'
    if (from === g.level) continue
    if (g.level === 'none') {
      const { error } = await db().from('mail_account_members').delete().eq('account_id', g.id).eq('user_id', userId)
      must(error)
    } else {
      if (from === 'none' && g.members.length >= MAX_MAIL_MEMBERS) throw new MailError(TMT.errLimit)
      await grant(g.id, actorId, companyId, userId, g.level === 'view')
    }
    changes.push({ email: g.email, from, to: g.level })
  }
  return changes
}

/** Skrzynki wybrane w zaproszeniu (sprawdzone wcześniej przez checkMailGrants). */
export async function saveInvitationMailboxes(invitationId: string, grants: MailboxGrant[]): Promise<void> {
  const rows = grants
    .filter(g => g.level !== 'none')
    .map(g => ({ invitation_id: invitationId, account_id: g.id, read_only: g.level === 'view' }))
  if (!rows.length) return
  const { error } = await db().from('mail_invitation_accounts').insert(rows)
  must(error)
}

/** Skrzynki w wysłanych zaproszeniach: id zaproszenia → adresy (lista „Wysłane zaproszenia”). */
export async function invitationMailboxes(invitationIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  if (!invitationIds.length) return map
  const { data, error } = await db()
    .from('mail_invitation_accounts')
    .select('invitation_id, account_id')
    .in('invitation_id', invitationIds)
  if (error || !data?.length) return map
  const { data: accounts } = await db()
    .from('mail_accounts')
    .select('id, email')
    .in('id', exactIds(data.map(r => String(r.account_id))))
  const email = new Map((accounts ?? []).map(a => [String(a.id), String(a.email)]))
  for (const r of data) {
    const e = email.get(String(r.account_id))
    if (e) map.set(String(r.invitation_id), [...(map.get(String(r.invitation_id)) ?? []), e])
  }
  return map
}

/**
 * Po dołączeniu do firmy z zaproszenia: najpierw znikają dawne dostępy do skrzynek tej firmy (osoba kiedyś odeszła),
 * potem dochodzą skrzynki z zaproszenia. Skrzynkę daje tylko jej właściciel, jeśli sam zapraszał i nadal jest w firmie.
 */
export async function applyInvitationMailboxes(invitationId: string, companyId: string, userId: string): Promise<void> {
  const { data: here, error } = await db().from('mail_accounts').select('id').eq('company_id', companyId)
  must(error)
  if (here?.length) {
    const { error: e } = await db()
      .from('mail_account_members')
      .delete()
      .eq('user_id', userId)
      .in(
        'account_id',
        here.map(a => String(a.id)),
      )
    must(e)
  }
  const { data: picked, error: e2 } = await db()
    .from('mail_invitation_accounts')
    .select('account_id, read_only')
    .eq('invitation_id', invitationId)
  must(e2)
  if (!picked?.length) return
  const { data: inv } = await db().from('company_invitations').select('created_by').eq('id', invitationId).maybeSingle()
  const inviter = (inv as { created_by?: string | null } | null)?.created_by
  if (!inviter || inviter === userId) return
  const boxes = new Map((await teamMailboxes(companyId, inviter)).map(b => [b.id, b]))
  for (const p of picked) {
    const b = boxes.get(String(p.account_id))
    if (!b?.mine || b.elsewhere !== null || b.members.length >= MAX_MAIL_MEMBERS) continue
    await grant(b.id, inviter, companyId, userId, p.read_only !== false)
  }
}
