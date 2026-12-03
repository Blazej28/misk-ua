/**
 * Własne poświadczenia KSeF (tabela ksef_credentials, migracja 136). MiSK nie występuje w KSeF jako pośrednik:
 *
 * - token firmy ('company_token'): firma generuje token KSeF na swój NIP i wkleja go w MiSK.
 *   Służy do pobierania (InvoiceRead) i – gdy ma InvoiceWrite – do wysyłki faktur tej firmy.
 * - certyfikat księgowej ('accountant_cert'): księgowa wgrywa swój certyfikat KSeF (osobowy albo biura na NIP)
 *   ze zgodą. Służy do POBIERANIA faktur firm, w których ma rolę Księgowa (klient nie musi nic nadawać, jeśli
 *   w KSeF dał już uprawnienie jej lub jej biuru). Wysyłka tym certyfikatem tylko wtedy, gdy kliknie ona sama.
 * - na końcu (okres przejściowy) certyfikat platformy z env (lib/ksef/ksef-client.ts → ksefCredentials).
 *
 * Sekrety są tylko zaszyfrowane (AES-256-GCM). Klucz: KSEF_CREDENTIALS_KEY (zalecany), inaczej
 * KSEF_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'

export type StoredSecret =
  | { type: 'token'; token: string; /** numer tokena w KSeF (gdy wygenerował go „Połącz z KSeF”) – do unieważnienia */ ref?: string }
  | { type: 'certificate'; certPem: string; keyPem: string; password: string }

export interface StoredCredential {
  id: string
  kind: 'company_token' | 'accountant_cert'
  userId: string | null
  userName: string | null
  secret: StoredSecret
}

function key(): Buffer {
  const secret =
    process.env.KSEF_CREDENTIALS_KEY || process.env.KSEF_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Brak sekretu serwera do szyfrowania poświadczeń KSeF')
  return createHash('sha256').update(`ksef-credentials:${secret}`).digest()
}

export function sealSecret(secret: StoredSecret): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(JSON.stringify(secret), 'utf8'), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')}`
}

export function openSecret(sealed: string): StoredSecret | null {
  try {
    if (!sealed.startsWith('v1.')) return null
    const raw = Buffer.from(sealed.slice(3), 'base64url')
    const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')) as StoredSecret
  } catch {
    return null
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

interface Row {
  id: string
  kind: 'company_token' | 'accountant_cert'
  user_id: string | null
  user_name: string | null
  encrypted: string
}

function toCred(r: Row): StoredCredential | null {
  const secret = openSecret(r.encrypted)
  return secret ? { id: r.id, kind: r.kind, userId: r.user_id, userName: r.user_name, secret } : null
}

/** Id osób z rolą Księgowa w firmie */
export async function accountantIds(supabase: Supa, companyId: string): Promise<string[]> {
  const { data } = await supabase.from('company_users').select('user_id').eq('company_id', companyId).eq('role', 'accountant')
  return Array.from(new Set((data ?? []).map((r: { user_id: string }) => String(r.user_id))))
}

/** Poświadczenia do POBIERANIA faktur firmy: token firmy, potem certyfikaty jej księgowych (ze zgodą). */
export async function downloadCredentials(companyId: string, supabase: Supa = createServiceRoleClient()): Promise<StoredCredential[]> {
  const out: StoredCredential[] = []
  const { data: tokens } = await supabase
    .from('ksef_credentials')
    .select('id, kind, user_id, user_name, encrypted')
    .eq('kind', 'company_token')
    .eq('company_id', companyId)
    .eq('can_read', true)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  for (const r of (tokens ?? []) as Row[]) {
    const c = toCred(r)
    if (c) out.push(c)
  }
  const ids = await accountantIds(supabase, companyId)
  if (ids.length) {
    const { data: certs } = await supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'accountant_cert')
      .in('user_id', ids)
      .not('consent_at', 'is', null)
      .is('revoked_at', null)
      .order('created_at', { ascending: false })
    for (const r of (certs ?? []) as Row[]) {
      const c = toCred(r)
      if (c) out.push(c)
    }
  }
  return out
}

/**
 * Poświadczenia do WYSYŁKI faktur firmy: token firmy z prawem wystawiania, a certyfikat księgowej tylko wtedy,
 * gdy wysyła ona sama (actorUserId) i ma w tej firmie rolę Księgowa.
 */
export async function sendCredentials(companyId: string, actorUserId?: string | null, supabase: Supa = createServiceRoleClient()): Promise<StoredCredential[]> {
  const out: StoredCredential[] = []
  const { data: tokens } = await supabase
    .from('ksef_credentials')
    .select('id, kind, user_id, user_name, encrypted')
    .eq('kind', 'company_token')
    .eq('company_id', companyId)
    .eq('can_write', true)
    .is('revoked_at', null)
    .order('created_at', { ascending: false })
  for (const r of (tokens ?? []) as Row[]) {
    const c = toCred(r)
    if (c) out.push(c)
  }
  if (actorUserId && (await accountantIds(supabase, companyId)).includes(String(actorUserId))) {
    const { data: certs } = await supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'accountant_cert')
      .eq('user_id', String(actorUserId))
      .is('revoked_at', null)
      .order('created_at', { ascending: false })
    for (const r of (certs ?? []) as Row[]) {
      const c = toCred(r)
      if (c) out.push(c)
    }
  }
  return out
}

export interface CredentialCheck {
  read: boolean
  write: boolean
  permissions: string[]
  at: string
  error?: string
}

/** Zapis wyniku logowania: kiedy użyto, z jakimi uprawnieniami w KSeF i w której firmie (tabela „Kto ma jaki dostęp”). */
export async function markCredentialUsed(
  id: string,
  r: { companyId?: string | null; error?: string | null; read?: boolean; write?: boolean; permissions?: string[] },
) {
  const supabase = createServiceRoleClient()
  const now = new Date().toISOString()
  const { data: row } = await supabase.from('ksef_credentials').select('company_checks').eq('id', id).maybeSingle()
  const checks = { ...((row?.company_checks as Record<string, CredentialCheck>) ?? {}) }
  if (r.companyId) {
    checks[r.companyId] = r.error
      ? { ...(checks[r.companyId] ?? { read: false, write: false, permissions: [] }), at: now, error: r.error.slice(0, 300) }
      : { read: !!r.read, write: !!r.write, permissions: r.permissions ?? [], at: now }
  }
  const upd: Record<string, unknown> = { company_checks: checks }
  if (r.error) upd.last_error = r.error.slice(0, 500)
  else {
    upd.last_used_at = now
    upd.last_error = null
    upd.permissions = r.permissions ?? null
  }
  await supabase.from('ksef_credentials').update(upd).eq('id', id)
}
