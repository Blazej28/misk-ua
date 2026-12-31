import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { MailError, type MailAccountPublic, type MailMemberInfo, type MailProvider } from './types'
import { MT } from './texts'
import { exactILike } from '@/lib/team-server'

/**
 * Skrzynki pocztowe: własne skrzynki osoby (user_id = właściciel) i skrzynki udostępnione jej przez właściciela
 * (mail_account_members – np. wspólna skrzynka biura: każdy czyta tę samą pocztę, ale wysyła z własnym nadawcą i podpisem).
 * is_private = skrzynka z części Prywatne (nie pokazuje się w firmowej Poczcie i nie da się jej udostępnić).
 */

/** Pełny wiersz mail_accounts (tylko serwer: z zaszyfrowanym hasłem / tokenami). */
export interface MailAccountRow {
  id: string
  user_id: string
  email: string
  display_name: string | null
  label: string | null
  provider: MailProvider
  imap_host: string | null
  imap_port: number | null
  imap_secure: boolean | null
  smtp_host: string | null
  smtp_port: number | null
  smtp_secure: boolean | null
  username: string | null
  signature: string | null
  last_error: string | null
  last_used_at: string | null
  created_at: string
  is_private: boolean | null
  company_id: string | null
  secret_sealed: string | null
  access_sealed: string | null
  token_expires_at: string | null
}

export interface MailAccess {
  account: MailAccountRow
  role: 'owner' | 'member'
  /** Tylko podgląd: osoba czyta skrzynkę, ale nie wysyła, nie usuwa i nie zmienia oznaczeń. */
  readOnly: boolean
  /** Nadawca i podpis tej osoby przy wysyłce. */
  senderName: string | null
  signature: string | null
}

export const MAX_MAIL_ACCOUNTS = 10
export const MAX_MAIL_MEMBERS = 30

function dbError(e: { code?: string; message?: string } | null): never {
  if (e && (isMissingTable(e) || /column .* does not exist/i.test(e.message ?? '')))
    throw new MailError(MT.errNoTable, 503)
  throw new MailError(e?.message ?? MT.errGeneric, 500)
}

const db = () => createServiceRoleClient()

function publicOf(
  a: MailAccountRow,
  o: {
    role: 'owner' | 'member'
    ownerName: string | null
    shared: number
    senderName: string | null
    signature: string | null
    readOnly?: boolean
  },
): MailAccountPublic {
  return {
    id: a.id,
    email: a.email,
    display_name: a.display_name,
    label: a.label,
    provider: a.provider,
    imap_host: a.imap_host,
    imap_port: a.imap_port,
    imap_secure: a.imap_secure,
    smtp_host: a.smtp_host,
    smtp_port: a.smtp_port,
    smtp_secure: a.smtp_secure,
    username: o.role === 'owner' ? a.username : null,
    signature: o.role === 'owner' ? a.signature : null,
    last_error: a.last_error,
    last_used_at: a.last_used_at,
    created_at: a.created_at,
    is_private: !!a.is_private,
    company_id: a.company_id,
    role: o.role,
    owner_name: o.ownerName,
    shared_count: o.shared,
    sender_name: o.senderName,
    my_signature: o.signature,
    read_only: !!o.readOnly,
  }
}

/** Firmy, w których osoba nadal jest (dostęp do wspólnej skrzynki znika razem z odejściem z firmy). */
async function memberCompanies(userId: string): Promise<Set<string>> {
  const { data } = await db().from('company_users').select('company_id').eq('user_id', userId)
  return new Set((data ?? []).map(r => String(r.company_id)))
}

/**
 * Właściciele skrzynek, którzy nadal są w tej firmie. Udostępnienie działa tylko, dopóki właściciel skrzynki w niej jest:
 * po odejściu nie widzi już skrzynki w Poczcie firmy, więc sam nie odbierze dostępu dawnym współpracownikom.
 * Superadmin udostępnia skrzynkę bez wpisu w company_users.
 */
async function ownersStillIn(companyId: string, ownerIds: string[]): Promise<Set<string>> {
  const ids = Array.from(new Set(ownerIds))
  if (!ids.length) return new Set()
  const { data, error } = await db()
    .from('company_users')
    .select('user_id')
    .eq('company_id', companyId)
    .in('user_id', ids)
  if (error) dbError(error)
  const still = new Set((data ?? []).map(r => String(r.user_id)))
  const gone = ids.filter(id => !still.has(id))
  if (!gone.length) return still
  const { data: admins, error: e2 } = await db().from('users').select('id').in('id', gone).eq('role', 'super_admin')
  if (e2) dbError(e2)
  for (const u of admins ?? []) still.add(String(u.id))
  return still
}

/** Osoby firmy: tylko im można udostępnić jej skrzynkę (kto o to prosi, sprawdza trasa). */
export async function companyUserIds(companyId: string): Promise<Set<string>> {
  const { data, error } = await db().from('company_users').select('user_id').eq('company_id', companyId)
  if (error) dbError(error)
  return new Set((data ?? []).map(r => String(r.user_id)))
}

async function userNames(ids: string[]): Promise<Map<string, { name: string; email: string }>> {
  if (!ids.length) return new Map()
  const { data } = await db().from('users').select('id, name, email').in('id', ids)
  return new Map(
    (data ?? []).map(u => [String(u.id), { name: String(u.name ?? u.email ?? ''), email: String(u.email ?? '') }]),
  )
}

/** Firmy, w których właściciel pokazuje swoje skrzynki (mail_account_companies). Brak wiersza = w firmie jej nie widać. */
async function companiesByAccount(accountIds: string[]): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>()
  if (!accountIds.length) return map
  const { data, error } = await db()
    .from('mail_account_companies')
    .select('account_id, company_id')
    .in('account_id', accountIds)
  if (error) dbError(error)
  for (const r of data ?? [])
    map.set(String(r.account_id), [...(map.get(String(r.account_id)) ?? []), String(r.company_id)])
  return map
}

/** Pokazuje skrzynkę w firmie (dopisanie, bez ruszania pozostałych firm). */
async function showInCompany(accountId: string, companyId: string): Promise<void> {
  const { error } = await db()
    .from('mail_account_companies')
    .upsert({ account_id: accountId, company_id: companyId }, { onConflict: 'account_id,company_id' })
  if (error) dbError(error)
}

/** Ustawia firmy, w których widać skrzynkę osoby (tylko firmy, do których osoba należy). */
export async function setMailCompanies(userId: string, accountId: string, companyIds: string[]): Promise<string[]> {
  const mine = await memberCompanies(userId)
  const want = Array.from(new Set(companyIds.filter(id => mine.has(id))))
  const current = (await companiesByAccount([accountId])).get(accountId) ?? []
  // Najpierw dopisanie, potem usunięcie: błąd w połowie nie zostawia skrzynki bez żadnej firmy
  for (const id of want) if (!current.includes(id)) await showInCompany(accountId, id)
  const remove = current.filter(id => !want.includes(id))
  if (remove.length) {
    const { error } = await db()
      .from('mail_account_companies')
      .delete()
      .eq('account_id', accountId)
      .in('company_id', remove)
    if (error) dbError(error)
  }
  return want
}

/**
 * Skrzynki osoby: firmowe (własne + udostępnione) albo prywatne (tylko własne).
 * companyId: firmowa Poczta pokazuje tylko skrzynki podpięte do tej firmy (własne: „Pokazuj w firmach”; udostępnione:
 * firma, której osobom właściciel je udostępnił). Nowa firma zaczyna bez skrzynek; bez wybranej firmy lista jest pusta.
 */
export async function listMailAccounts(
  userId: string,
  scope: 'company' | 'private' = 'company',
  companyId?: string | null,
): Promise<MailAccountPublic[]> {
  if (scope === 'company' && !companyId) return []
  // Niezależne zapytania naraz (wcześniej 7 po kolei)
  const [{ data: own, error }, memRes] = await Promise.all([
    db()
      .from('mail_accounts')
      .select('*')
      .eq('user_id', userId)
      .eq('is_private', scope === 'private')
      .order('created_at'),
    scope === 'company'
      ? db().from('mail_account_members').select('account_id, display_name, signature, read_only').eq('user_id', userId)
      : Promise.resolve(null),
  ])
  if (error) dbError(error)
  type Member = { display_name: string | null; signature: string | null; read_only: boolean | null }
  const allOwn = (own ?? []) as MailAccountRow[]
  const shownIn = scope === 'company' ? await companiesByAccount(allOwn.map(r => r.id)) : new Map<string, string[]>()
  const ownRows = scope === 'private' ? allOwn : allOwn.filter(r => shownIn.get(r.id)?.includes(companyId!))
  let shared: { row: MailAccountRow; member: Member }[] = []
  if (memRes) {
    const { data: mem, error: e2 } = memRes
    if (e2) dbError(e2)
    const ids = (mem ?? []).map(m => m.account_id as string)
    if (ids.length) {
      const [{ data: rows, error: e3 }, inCompanies] = await Promise.all([
        db().from('mail_accounts').select('*').in('id', ids).eq('is_private', false),
        memberCompanies(userId),
      ])
      if (e3) dbError(e3)
      const here = ((rows ?? []) as MailAccountRow[]).filter(
        r => r.company_id === companyId && inCompanies.has(String(r.company_id)),
      )
      const owners = await ownersStillIn(
        companyId!,
        here.map(r => r.user_id),
      )
      shared = here
        .filter(r => owners.has(r.user_id))
        .map(row => ({
          row,
          member: (mem ?? []).find(m => m.account_id === row.id) as Member,
        }))
    }
  }
  const allIds = [...ownRows.map(r => r.id), ...shared.map(s => s.row.id)]
  const counts = new Map<string, number>()
  const [memberRows, names] = await Promise.all([
    allIds.length
      ? db()
          .from('mail_account_members')
          .select('account_id')
          .in('account_id', allIds)
          .then(r => r.data)
      : Promise.resolve(null),
    userNames([userId, ...shared.map(s => s.row.user_id)]),
  ])
  for (const r of memberRows ?? []) counts.set(r.account_id as string, (counts.get(r.account_id as string) ?? 0) + 1)
  const me = names.get(userId)?.name ?? null
  return [
    ...ownRows.map(a => ({
      ...publicOf(a, {
        role: 'owner',
        ownerName: me,
        shared: counts.get(a.id) ?? 0,
        senderName: a.display_name || me,
        signature: a.signature,
      }),
      shown_in: shownIn.get(a.id) ?? [],
    })),
    ...shared.map(({ row, member }) =>
      publicOf(row, {
        role: 'member',
        ownerName: names.get(row.user_id)?.name ?? null,
        shared: counts.get(row.id) ?? 0,
        senderName: member?.display_name || me,
        signature: member?.signature ?? null,
        readOnly: !!member?.read_only,
      }),
    ),
  ]
}

/** Skrzynka dostępna dla osoby: własna albo udostępniona jej przez właściciela. */
export async function getMailAccess(userId: string, id: string | null | undefined): Promise<MailAccess> {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new MailError(MT.errNotFound, 404)
  const { data, error } = await db().from('mail_accounts').select('*').eq('id', id).maybeSingle()
  if (error) dbError(error)
  const a = data as MailAccountRow | null
  if (!a) throw new MailError(MT.errNotFound, 404)
  if (a.user_id === userId) {
    const me = (await userNames([userId])).get(userId)?.name ?? null
    return { account: a, role: 'owner', readOnly: false, senderName: a.display_name || me, signature: a.signature }
  }
  if (a.is_private) throw new MailError(MT.errNotFound, 404)
  const { data: m, error: e2 } = await db()
    .from('mail_account_members')
    .select('display_name, signature, read_only')
    .eq('account_id', id)
    .eq('user_id', userId)
    .maybeSingle()
  if (e2) dbError(e2)
  if (!m || !a.company_id || !(await memberCompanies(userId)).has(String(a.company_id)))
    throw new MailError(MT.errNotFound, 404)
  if (!(await ownersStillIn(String(a.company_id), [a.user_id])).has(a.user_id)) throw new MailError(MT.errNotFound, 404)
  const me = (await userNames([userId])).get(userId)?.name ?? null
  return {
    account: a,
    role: 'member',
    readOnly: !!m.read_only,
    senderName: (m.display_name as string | null) || me,
    signature: (m.signature as string | null) ?? null,
  }
}

export async function publicForAccess(userId: string, acc: MailAccess): Promise<MailAccountPublic> {
  const { count } = await db()
    .from('mail_account_members')
    .select('account_id', { count: 'exact', head: true })
    .eq('account_id', acc.account.id)
  const owner = (await userNames([acc.account.user_id])).get(acc.account.user_id)?.name ?? null
  return publicOf(acc.account, {
    role: acc.role,
    ownerName: owner,
    shared: count ?? 0,
    senderName: acc.senderName,
    signature: acc.signature,
    readOnly: acc.readOnly,
  })
}

export interface NewMailAccount {
  provider: MailProvider
  email: string
  is_private?: boolean
  display_name?: string | null
  label?: string | null
  imap_host?: string | null
  imap_port?: number | null
  imap_secure?: boolean | null
  smtp_host?: string | null
  smtp_port?: number | null
  smtp_secure?: boolean | null
  username?: string | null
  secret_sealed: string
  access_sealed?: string | null
  token_expires_at?: string | null
}

/**
 * Nowa skrzynka albo ponowne połączenie tej samej (ten sam adres) – bez dubli. Zwraca id.
 * companyId: firma, w której podłączono skrzynkę – tylko w niej jest widoczna (pozostałe firmy osoby dopisuje się
 * w „Pokazuj w firmach”). Ponowne połączenie (ten sam adres) odświeża hasło/token i pokazuje skrzynkę także w tej firmie.
 * Ten sam adres może być podłączony osobno w poczcie prywatnej i w firmowej (dwie skrzynki, migracja 398).
 */
export async function upsertMailAccount(userId: string, a: NewMailAccount, companyId?: string | null): Promise<string> {
  const email = a.email.trim().toLowerCase()
  // Firmowa skrzynka musi mieć firmę, inaczej nie byłoby jej nigdzie widać
  if (!a.is_private && !companyId) throw new MailError(MT.errNoCompany)
  const { data: existing, error: e1 } = await db()
    .from('mail_accounts')
    .select('id')
    .eq('user_id', userId)
    .eq('is_private', !!a.is_private)
    .ilike('email', exactILike(email))
  if (e1) dbError(e1)
  const now = new Date().toISOString()
  const row: Record<string, unknown> = { ...a, email, user_id: userId, last_error: null, updated_at: now }
  if (existing?.length) {
    const id = existing[0].id as string
    // Ponowne połączenie nie zmienia, czy skrzynka jest prywatna (i komu ją udostępniono)
    delete row.is_private
    const { error } = await db().from('mail_accounts').update(row).eq('id', id)
    if (error) dbError(error)
    if (!a.is_private) await showInCompany(id, companyId!)
    return id
  }
  const { count } = await db().from('mail_accounts').select('id', { count: 'exact', head: true }).eq('user_id', userId)
  if ((count ?? 0) >= MAX_MAIL_ACCOUNTS) throw new MailError(MT.errLimit)
  const { data, error } = await db()
    .from('mail_accounts')
    .insert({ ...row, is_private: !!a.is_private })
    .select('id')
    .single()
  if (error) dbError(error)
  const id = data.id as string
  if (!a.is_private) await showInCompany(id, companyId!)
  return id
}

export async function updateMailAccount(userId: string, id: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await db()
    .from('mail_accounts')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
  if (error) dbError(error)
}

/** Nadawca i podpis współużytkownika (każda osoba ma własne). */
export async function updateMailMember(
  userId: string,
  accountId: string,
  patch: { display_name?: string | null; signature?: string | null },
): Promise<void> {
  const { error } = await db()
    .from('mail_account_members')
    .update(patch)
    .eq('account_id', accountId)
    .eq('user_id', userId)
  if (error) dbError(error)
}

export async function deleteMailAccount(userId: string, id: string): Promise<void> {
  const { error } = await db().from('mail_accounts').delete().eq('id', id).eq('user_id', userId)
  if (error) dbError(error)
}

export async function leaveMailAccount(userId: string, id: string): Promise<void> {
  const { error } = await db().from('mail_account_members').delete().eq('account_id', id).eq('user_id', userId)
  if (error) dbError(error)
}

/** Osoby firmy, którym właściciel może udostępnić skrzynkę, z zaznaczeniem, kto już ma dostęp. */
export async function mailShareCandidates(
  ownerId: string,
  accountId: string,
  companyId: string,
): Promise<MailMemberInfo[]> {
  const ids = [...(await companyUserIds(companyId))].filter(id => id !== ownerId)
  const { data: mem } = await db().from('mail_account_members').select('user_id, read_only').eq('account_id', accountId)
  const current = new Set((mem ?? []).map(m => String(m.user_id)))
  const readOnly = new Set((mem ?? []).filter(m => m.read_only).map(m => String(m.user_id)))
  const names = await userNames(Array.from(new Set([...ids, ...current])))
  return Array.from(new Set([...ids, ...current]))
    .map(id => ({
      user_id: id,
      name: names.get(id)?.name ?? '',
      email: names.get(id)?.email ?? '',
      member: current.has(id),
      read_only: readOnly.has(id),
    }))
    .filter(m => m.name || m.email)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Ustawia listę osób z dostępem do skrzynki (tylko osoby tej firmy; dodawanie i odbieranie dostępu). */
export async function setMailMembers(
  ownerId: string,
  accountId: string,
  companyId: string,
  userIds: string[],
): Promise<void> {
  const allowed = await companyUserIds(companyId)
  const want = Array.from(new Set(userIds.filter(id => id !== ownerId && allowed.has(id)))).slice(0, MAX_MAIL_MEMBERS)
  const { data: mem } = await db().from('mail_account_members').select('user_id').eq('account_id', accountId)
  const current = new Set((mem ?? []).map(m => String(m.user_id)))
  const remove = [...current].filter(id => !want.includes(id))
  const add = want.filter(id => !current.has(id))
  if (remove.length) {
    const { error: e } = await db()
      .from('mail_account_members')
      .delete()
      .eq('account_id', accountId)
      .in('user_id', remove)
    if (e) dbError(e)
  }
  if (add.length) {
    const { error: e } = await db()
      .from('mail_account_members')
      .insert(add.map(user_id => ({ account_id: accountId, user_id, added_by: ownerId })))
    if (e) dbError(e)
  }
  const { error: e3 } = await db()
    .from('mail_accounts')
    .update({ company_id: want.length ? companyId : null, updated_at: new Date().toISOString() })
    .eq('id', accountId)
    .eq('user_id', ownerId)
  if (e3) dbError(e3)
  // Udostępniona w tej firmie = widać ją w niej także u właściciela
  if (want.length) await showInCompany(accountId, companyId)
}

/** Zapis stanu po użyciu skrzynki: ostatni błąd (albo jego brak) i czas. */
export async function noteMailAccountUse(id: string, error: string | null): Promise<void> {
  await db()
    .from('mail_accounts')
    .update({ last_error: error ? error.slice(0, 500) : null, last_used_at: new Date().toISOString() })
    .eq('id', id)
    .then(
      () => null,
      () => null,
    )
}
