import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { MailError, type MailAccountPublic, type MailProvider } from './types'
import { MT } from './texts'

/** Pełny wiersz mail_accounts (tylko serwer: z zaszyfrowanym hasłem / tokenami). */
export interface MailAccountRow extends MailAccountPublic {
  user_id: string
  secret_sealed: string | null
  access_sealed: string | null
  token_expires_at: string | null
}

export const MAX_MAIL_ACCOUNTS = 10

const PUBLIC_COLS =
  'id, email, display_name, label, provider, imap_host, imap_port, imap_secure, smtp_host, smtp_port, smtp_secure, username, signature, last_error, last_used_at, created_at'

function dbError(e: { code?: string; message?: string } | null): never {
  if (e && isMissingTable(e)) throw new MailError(MT.errNoTable, 503)
  throw new MailError(e?.message ?? MT.errGeneric, 500)
}

export async function listMailAccounts(userId: string): Promise<MailAccountPublic[]> {
  const { data, error } = await createServiceRoleClient().from('mail_accounts').select(PUBLIC_COLS).eq('user_id', userId).order('created_at')
  if (error) dbError(error)
  return (data ?? []) as MailAccountPublic[]
}

/** Skrzynka tej osoby (cudza = brak). */
export async function getOwnMailAccount(userId: string, id: string | null | undefined): Promise<MailAccountRow> {
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) throw new MailError(MT.errNotFound, 404)
  const { data, error } = await createServiceRoleClient().from('mail_accounts').select('*').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) dbError(error)
  if (!data) throw new MailError(MT.errNotFound, 404)
  return data as MailAccountRow
}

export function toPublic(a: MailAccountRow): MailAccountPublic {
  const { user_id: _u, secret_sealed: _s, access_sealed: _a, token_expires_at: _t, ...rest } = a as MailAccountRow & Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of PUBLIC_COLS.split(', ')) out[k] = (rest as Record<string, unknown>)[k] ?? null
  return out as unknown as MailAccountPublic
}

export interface NewMailAccount {
  provider: MailProvider
  email: string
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

/** Nowa skrzynka albo ponowne połączenie tej samej (ten sam adres i rodzaj) – bez dubli. */
export async function upsertMailAccount(userId: string, a: NewMailAccount): Promise<MailAccountPublic> {
  const db = createServiceRoleClient()
  const email = a.email.trim().toLowerCase()
  const { data: existing, error: e1 } = await db.from('mail_accounts').select('id').eq('user_id', userId).ilike('email', email)
  if (e1) dbError(e1)
  const now = new Date().toISOString()
  const row = { ...a, email, user_id: userId, last_error: null, updated_at: now }
  if (existing?.length) {
    const { data, error } = await db.from('mail_accounts').update(row).eq('id', existing[0].id).select(PUBLIC_COLS).single()
    if (error) dbError(error)
    return data as MailAccountPublic
  }
  const { count } = await db.from('mail_accounts').select('id', { count: 'exact', head: true }).eq('user_id', userId)
  if ((count ?? 0) >= MAX_MAIL_ACCOUNTS) throw new MailError(MT.errLimit)
  const { data, error } = await db.from('mail_accounts').insert(row).select(PUBLIC_COLS).single()
  if (error) dbError(error)
  return data as MailAccountPublic
}

export async function updateMailAccount(userId: string, id: string, patch: Record<string, unknown>): Promise<MailAccountPublic> {
  const { data, error } = await createServiceRoleClient()
    .from('mail_accounts')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .select(PUBLIC_COLS)
    .single()
  if (error) dbError(error)
  return data as MailAccountPublic
}

export async function deleteMailAccount(userId: string, id: string): Promise<void> {
  const { error } = await createServiceRoleClient().from('mail_accounts').delete().eq('id', id).eq('user_id', userId)
  if (error) dbError(error)
}

/** Zapis stanu po użyciu skrzynki: ostatni błąd (albo jego brak) i czas. */
export async function noteMailAccountUse(id: string, error: string | null): Promise<void> {
  await createServiceRoleClient()
    .from('mail_accounts')
    .update({ last_error: error ? error.slice(0, 500) : null, last_used_at: new Date().toISOString() })
    .eq('id', id)
    .then(() => null, () => null)
}
