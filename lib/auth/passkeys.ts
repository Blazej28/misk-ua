import { createHash } from 'node:crypto'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Klucze dostępu (passkey / WebAuthn) jako drugi krok logowania – zamiast kodu z aplikacji (migracja 472).
 * Odcisk palca / twarz / PIN sprawdza samo urządzenie (Windows Hello, Touch ID, telefon); serwer dostaje tylko podpis
 * jednorazowego wyzwania i sprawdza go kluczem publicznym zapisanym przy „Dodaj klucz dostępu”.
 *
 * Wyzwanie (users.passkey_challenge) jest jednorazowe i ważne 5 minut: zabierane z bazy warunkowo przed sprawdzeniem,
 * więc ta sama odpowiedź urządzenia nie zadziała drugi raz (dwa równoległe logowania – przejdzie jedno).
 * Domena klucza (rpID): dla adresów *.misk.work i *.mojasuperksiegowa.pl – domena główna (klucz z pl.misk.work działa
 * też na www/app tej domeny), dla innych adresów (np. podgląd Vercel) – sam adres. Klucz działa tylko na swojej domenie.
 */

/** Domeny główne: klucz zapisany na dowolnej subdomenie działa na wszystkich subdomenach tej domeny. */
const PARENT_DOMAINS = ['misk.work', 'mojasuperksiegowa.pl']

export const PASSKEY_CHALLENGE_TTL_MS = 5 * 60_000
export const MAX_PASSKEYS = 10
const RP_NAME = 'MiSK'

export interface PasskeyUser {
  id: string
  email?: string | null
  name?: string | null
  passkey_enabled_at?: string | null
  passkey_challenge?: string | null
  passkey_challenge_at?: string | null
}

export interface PasskeyRow {
  id: string
  user_id: string
  credential_id: string
  public_key: string
  counter: number | string
  transports: string[] | null
  device_type: string | null
  backed_up: boolean
  rp_id: string
  name: string
  created_at: string
  last_used_at: string | null
}

export interface RelyingParty {
  rpID: string
  origin: string
}

export function passkeyEnabled(u: { passkey_enabled_at?: unknown } | null | undefined): boolean {
  return !!u?.passkey_enabled_at
}

const first = (v: string | null) => (v ?? '').split(',')[0].trim()

/** Domena i adres strony z nagłówków żądania (Vercel: x-forwarded-host / x-forwarded-proto). */
export function relyingParty(headers: Headers): RelyingParty | null {
  const host = (first(headers.get('x-forwarded-host')) || first(headers.get('host'))).toLowerCase()
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/.test(host)) return null
  const hostname = host.replace(/:\d+$/, '')
  const local = hostname === 'localhost' || hostname === '127.0.0.1'
  const proto = first(headers.get('x-forwarded-proto')) || (local ? 'http' : 'https')
  if (proto !== 'https' && !(local && proto === 'http')) return null
  const rpID = PARENT_DOMAINS.find(d => hostname === d || hostname.endsWith(`.${d}`)) ?? hostname
  return { rpID, origin: `${proto}://${host}` }
}

/** Nazwa urządzenia do listy kluczy z User-Agent (np. „Windows · Chrome”). */
export function deviceLabel(ua: string | null | undefined): { os: string; browser: string } {
  const s = ua ?? ''
  const os = /iPhone/.test(s)
    ? 'iPhone'
    : /iPad/.test(s)
      ? 'iPad'
      : /Android/.test(s)
        ? 'Android'
        : /Windows/.test(s)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(s)
            ? 'Mac'
            : /Linux/.test(s)
              ? 'Linux'
              : ''
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\//.test(s)
      ? 'Opera'
      : /Firefox\/|FxiOS/.test(s)
        ? 'Firefox'
        : /Chrome\/|CriOS/.test(s)
          ? 'Chrome'
          : /Safari\//.test(s)
            ? 'Safari'
            : ''
  return { os, browser }
}

/** Identyfikator osoby dla urządzenia: skrót id konta (nie zdradza adresu e-mail ani id z bazy). */
function webauthnUserId(userId: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(`misk-passkey:${userId}`).digest())
}

export async function listPasskeys(userId: string): Promise<PasskeyRow[]> {
  const { data, error } = await createServiceRoleClient()
    .from('user_passkeys')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true })
  if (error) return []
  return (data ?? []) as PasskeyRow[]
}

async function saveChallenge(userId: string, challenge: string): Promise<boolean> {
  const { error } = await createServiceRoleClient()
    .from('users')
    .update({ passkey_challenge: challenge, passkey_challenge_at: new Date().toISOString() })
    .eq('id', userId)
  return !error
}

/**
 * Zabiera wyzwanie z bazy (jednorazowo). null = brak, przeterminowane albo zabrane już przez inne żądanie.
 */
export async function takeChallenge(u: PasskeyUser, now = Date.now()): Promise<string | null> {
  const c = u.passkey_challenge
  if (!c) return null
  const at = Date.parse(u.passkey_challenge_at ?? '')
  const { data, error } = await createServiceRoleClient()
    .from('users')
    .update({ passkey_challenge: null, passkey_challenge_at: null })
    .eq('id', u.id)
    .eq('passkey_challenge', c)
    .select('id')
  if (error || !data?.length) return null
  if (!Number.isFinite(at) || now - at > PASSKEY_CHALLENGE_TTL_MS || at - now > 60_000) return null
  return c
}

const transportsOf = (r: PasskeyRow) => (r.transports ?? []) as AuthenticatorTransport[]

/** Opcje dla przeglądarki przy „Dodaj klucz dostępu” (klucze, które osoba już ma, są wykluczone). */
export async function registrationOptions(
  u: PasskeyUser,
  rp: RelyingParty,
  existing: PasskeyRow[],
): Promise<PublicKeyCredentialCreationOptionsJSON | null> {
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: rp.rpID,
    userID: webauthnUserId(u.id),
    userName: u.email || u.id,
    userDisplayName: u.name || u.email || '',
    attestationType: 'none',
    excludeCredentials: existing
      .filter(r => r.rp_id === rp.rpID)
      .map(r => ({ id: r.credential_id, transports: transportsOf(r) })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
    timeout: 120_000,
  })
  return (await saveChallenge(u.id, options.challenge)) ? options : null
}

/** Sprawdza odpowiedź urządzenia i zapisuje klucz publiczny. */
export async function finishRegistration(
  u: PasskeyUser,
  response: RegistrationResponseJSON,
  rp: RelyingParty,
  name: string,
): Promise<'ok' | 'expired' | 'invalid' | 'duplicate' | 'failed'> {
  const challenge = await takeChallenge(u)
  if (!challenge) return 'expired'
  let info
  try {
    const v = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
    })
    if (!v.verified) return 'invalid'
    info = v.registrationInfo
  } catch {
    return 'invalid'
  }
  const supabase = createServiceRoleClient()
  const { error } = await supabase.from('user_passkeys').insert({
    user_id: u.id,
    credential_id: info.credential.id,
    public_key: Buffer.from(info.credential.publicKey).toString('base64url'),
    counter: info.credential.counter,
    transports: info.credential.transports ?? null,
    device_type: info.credentialDeviceType,
    backed_up: info.credentialBackedUp,
    rp_id: rp.rpID,
    name: name.slice(0, 80),
  })
  if (error) return error.code === '23505' ? 'duplicate' : 'failed'
  if (!u.passkey_enabled_at) {
    await supabase.from('users').update({ passkey_enabled_at: new Date().toISOString() }).eq('id', u.id)
  }
  return 'ok'
}

/** Po usunięciu klucza: gdy nie ma już żadnego, logowanie wraca do samego hasła (albo hasła + kodu 2FA). */
export async function refreshPasskeyFlag(userId: string): Promise<void> {
  const left = await listPasskeys(userId)
  await createServiceRoleClient()
    .from('users')
    .update({ passkey_enabled_at: left.length ? (left[0].created_at ?? new Date().toISOString()) : null })
    .eq('id', userId)
}

/** Opcje dla przeglądarki w drugim kroku logowania (tylko klucze tej domeny). null = brak kluczy dla tej domeny. */
export async function authenticationOptions(
  u: PasskeyUser,
  rp: RelyingParty,
): Promise<PublicKeyCredentialRequestOptionsJSON | null> {
  const rows = (await listPasskeys(u.id)).filter(r => r.rp_id === rp.rpID)
  if (!rows.length) return null
  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    allowCredentials: rows.map(r => ({ id: r.credential_id, transports: transportsOf(r) })),
    userVerification: 'required',
    timeout: 120_000,
  })
  return (await saveChallenge(u.id, options.challenge)) ? options : null
}

/** Drugi krok logowania kluczem dostępu: true = podpis poprawny (licznik i „ostatnio użyty” zapisane). */
export async function verifyPasskeyLogin(
  u: PasskeyUser,
  response: AuthenticationResponseJSON,
  rp: RelyingParty,
): Promise<boolean> {
  if (!response || typeof response !== 'object' || typeof response.id !== 'string') return false
  const challenge = await takeChallenge(u)
  if (!challenge) return false
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('user_passkeys')
    .select('*')
    .eq('user_id', u.id)
    .eq('credential_id', response.id)
    .maybeSingle()
  const row = data as PasskeyRow | null
  if (!row || row.rp_id !== rp.rpID) return false
  try {
    const v = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: rp.origin,
      expectedRPID: rp.rpID,
      requireUserVerification: true,
      credential: {
        id: row.credential_id,
        publicKey: new Uint8Array(Buffer.from(row.public_key, 'base64url')),
        counter: Number(row.counter) || 0,
        transports: transportsOf(row),
      },
    })
    if (!v.verified) return false
    await supabase
      .from('user_passkeys')
      .update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() })
      .eq('id', row.id)
    return true
  } catch {
    return false
  }
}
