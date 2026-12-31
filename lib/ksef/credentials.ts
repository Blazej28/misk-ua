/**
 * Własne poświadczenia KSeF (tabela ksef_credentials, migracja 136). MiSK nie występuje w KSeF jako pośrednik:
 *
 * - token firmy ('company_token'): firma generuje token KSeF na swój NIP i wkleja go w MiSK.
 *   Służy do pobierania (InvoiceRead) i – gdy ma InvoiceWrite – do wysyłki faktur tej firmy.
 * - certyfikat księgowej ('accountant_cert'): księgowa wgrywa swój certyfikat KSeF (osobowy albo biura na NIP)
 *   ze zgodą. Służy do POBIERANIA faktur firm, w których ma rolę Księgowa (klient nie musi nic nadawać, jeśli
 *   w KSeF dał już uprawnienie jej lub jej biuru). Wysyłka tym certyfikatem tylko wtedy, gdy kliknie ona sama.
 * - token osoby ('user_token'): token KSeF wygenerowany przez konkretną osobę w kontekście NIP firmy (w KSeF
 *   autorem jest ta osoba). Służy do WYSYŁKI, gdy wysyła ta osoba, a jeśli ma prawo przeglądania – także do
 *   POBIERANIA faktur dla całej firmy.
 *
 * Zasady (od 4.12.2026, dla wszystkich firm):
 * - pobieranie jest wspólne: jeśli ktokolwiek w firmie ma dostęp do pobierania, pobierają wszyscy uprawnieni w MiSK,
 * - wysyłka tylko własnym dostępem osoby, która klika „Wyślij”: jej token, token firmy dodany przez nią (w KSeF
 *   jest jego autorem) albo certyfikat księgowej, gdy wysyła ona sama. Bez wysyłki cudzym tokenem.
 * - certyfikat platformy z env jest wyłączony od 3.12.2026 (lib/ksef/ksef-client.ts → platformCertEnabled).
 *
 * Sekrety są tylko zaszyfrowane (AES-256-GCM). Klucz: MISK_DATA_KEY (zalecany), inaczej KSEF_CREDENTIALS_KEY /
 * KSEF_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY; odczyt próbuje wszystkich (lib/security/data-key.ts).
 */
import { readChecked, readLogged } from '@/lib/supabase/checked'
import { makeSealer } from '@/lib/security/data-key'
import { createServiceRoleClient } from '@/lib/supabase/server'

export type CredentialKind = 'company_token' | 'accountant_cert' | 'user_token'

export type StoredSecret =
  | {
      type: 'token'
      token: string
      /** numer tokena w KSeF (gdy wygenerował go „Połącz z KSeF”) – do unieważnienia */ ref?: string
    }
  | { type: 'certificate'; certPem: string; keyPem: string; password: string }

export interface StoredCredential {
  id: string
  kind: CredentialKind
  userId: string | null
  userName: string | null
  secret: StoredSecret
}

export const ksefCredentialSealer = makeSealer({
  label: 'ksef-credentials',
  legacy: ['KSEF_CREDENTIALS_KEY', 'KSEF_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania poświadczeń KSeF',
})

export function sealSecret(secret: StoredSecret): string {
  return ksefCredentialSealer.seal(JSON.stringify(secret))
}

export function openSecret(sealed: string): StoredSecret | null {
  try {
    if (!sealed.startsWith('v1.')) return null
    return JSON.parse(ksefCredentialSealer.open(sealed)) as StoredSecret
  } catch {
    return null
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

interface Row {
  id: string
  kind: CredentialKind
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
  const { data } = await readChecked(
    supabase.from('company_users').select('user_id').eq('company_id', companyId).eq('role', 'accountant'),
  )
  return Array.from(new Set((data ?? []).map((r: { user_id: string }) => String(r.user_id))))
}

/** Poświadczenia do POBIERANIA faktur firmy (wspólne dla wszystkich w firmie): token firmy, tokeny osób z prawem przeglądania, certyfikaty księgowych (ze zgodą). */
export async function downloadCredentials(
  companyId: string,
  supabase: Supa = createServiceRoleClient(),
): Promise<StoredCredential[]> {
  const out: StoredCredential[] = []
  const { data: tokens } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'company_token')
      .eq('company_id', companyId)
      .eq('can_read', true)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  )
  for (const r of (tokens ?? []) as Row[]) {
    const c = toCred(r)
    if (c) out.push(c)
  }
  // Tokeny osób z prawem przeglądania – pobieranie jest wspólne dla całej firmy
  const { data: personal } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'user_token')
      .eq('company_id', companyId)
      .eq('can_read', true)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  )
  for (const r of (personal ?? []) as Row[]) {
    const c = toCred(r)
    if (c) out.push(c)
  }
  const ids = await accountantIds(supabase, companyId)
  if (ids.length) {
    const { data: certs } = await readChecked(
      supabase
        .from('ksef_credentials')
        .select('id, kind, user_id, user_name, encrypted')
        .eq('kind', 'accountant_cert')
        .in('user_id', ids)
        .not('consent_at', 'is', null)
        .is('revoked_at', null)
        .order('created_at', { ascending: false }),
    )
    for (const r of (certs ?? []) as Row[]) {
      const c = toCred(r)
      if (c) out.push(c)
    }
  }
  return out
}

/** Wszystkie aktywne tokeny osób w firmie (do sprawdzania w KSeF) */
export async function userTokenCredentials(
  companyId: string,
  supabase: Supa = createServiceRoleClient(),
): Promise<StoredCredential[]> {
  const { data } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'user_token')
      .eq('company_id', companyId)
      .is('revoked_at', null),
  )
  return ((data ?? []) as Row[]).map(toCred).filter((c): c is StoredCredential => !!c)
}

/** Wysyłka do KSeF zawsze tylko własnym dostępem osoby (zasada dla wszystkich firm od 4.12.2026). */
export const SEND_OWN_ACCESS_ONLY = true

/** Zgodność wsteczna: zawsze true (dawne ustawienie firmy „Wysyłka tylko własnym tokenem” jest teraz stałą zasadą). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function sendOwnTokenOnly(_companyId?: string, _supabase?: Supa): Promise<boolean> {
  return SEND_OWN_ACCESS_ONLY
}

/**
 * Poświadczenia do WYSYŁKI faktur firmy – tylko własny dostęp osoby, która wysyła:
 *  1. jej własny token (user_token z prawem wystawiania),
 *  2. certyfikat księgowej – gdy wysyła ona sama i ma w tej firmie rolę Księgowa,
 *  3. token firmy z prawem wystawiania, który dodała ta osoba (w KSeF jest jego autorem).
 * Bez osoby (actorUserId) nic nie zwraca – wysyłka zawsze ma autora.
 */
export async function sendCredentials(
  companyId: string,
  actorUserId?: string | null,
  supabase: Supa = createServiceRoleClient(),
): Promise<StoredCredential[]> {
  const out: StoredCredential[] = []
  if (!actorUserId) return out
  const push = (rows: Row[] | null | undefined) => {
    for (const r of rows ?? []) {
      const c = toCred(r)
      if (c) out.push(c)
    }
  }
  const { data: mine } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'user_token')
      .eq('company_id', companyId)
      .eq('user_id', String(actorUserId))
      .eq('can_write', true)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  )
  push(mine as Row[])
  if ((await accountantIds(supabase, companyId)).includes(String(actorUserId))) {
    const { data: certs } = await readChecked(
      supabase
        .from('ksef_credentials')
        .select('id, kind, user_id, user_name, encrypted')
        .eq('kind', 'accountant_cert')
        .eq('user_id', String(actorUserId))
        .is('revoked_at', null)
        .order('created_at', { ascending: false }),
    )
    push(certs as Row[])
  }
  const { data: authored } = await readChecked(
    supabase
      .from('ksef_credentials')
      .select('id, kind, user_id, user_name, encrypted')
      .eq('kind', 'company_token')
      .eq('company_id', companyId)
      .eq('user_id', String(actorUserId))
      .eq('can_write', true)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  )
  push(authored as Row[])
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
  const { data: row } = await readLogged(
    supabase.from('ksef_credentials').select('company_checks').eq('id', id).maybeSingle(),
  )
  const checks = { ...((row?.company_checks as Record<string, CredentialCheck>) ?? {}) }
  if (r.companyId) {
    checks[r.companyId] = r.error
      ? {
          ...(checks[r.companyId] ?? { read: false, write: false, permissions: [] }),
          at: now,
          error: r.error.slice(0, 300),
        }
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
