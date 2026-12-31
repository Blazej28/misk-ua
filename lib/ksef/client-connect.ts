/**
 * „Połącz z KSeF” – firma łączy się z KSeF SAMA, a MiSK nie dostaje w KSeF żadnych uprawnień.
 * Klient loguje się swoją tożsamością (Profil Zaufany, podpis kwalifikowany, token KSeF albo certyfikat KSeF),
 * a serwer w jego sesji tworzy TOKEN KSeF FIRMY (przeglądanie + wystawianie faktur) i zapisuje go zaszyfrowany
 * w ksef_credentials (lib/ksef/credentials.ts). Przy logowaniu tokenem zapisujemy ten wklejony token.
 *
 * Przebieg:
 *  1. start   – wyzwanie z KSeF i niepodpisany XML AuthTokenRequest dla NIP firmy,
 *  2. submit  – podpisany XML (albo token / certyfikat) idzie do KSeF,
 *  3. status  – odpytywanie KSeF; po sukcesie: dostęp klienta → token firmy → usunięcie starych uprawnień
 *               nadanych kiedyś przez MiSK (PESEL / podmiot) → koniec sesji klienta → test połączenia tokenem.
 *
 * Podpis, certyfikat i hasło klienta nie są zapisywane. Stan między krokami jedzie do przeglądarki
 * jako zaszyfrowany i podpisany pakiet (AES-256-GCM, klucz z sekretu serwera).
 */
import { readChecked, readLogged } from '@/lib/supabase/checked'
import { ksefApiBase } from '@/lib/ksef/environment'
import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'
import { ksefHttp } from '@/lib/ksef/http'
import { X509Certificate, createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'
import { KSEF_GRANT_TARGET, KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import { openSecret, sealSecret, type StoredSecret } from '@/lib/ksef/credentials'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchGrants, revokeGrants } from '@/lib/ksef/permissions'
import { buildAuthTokenRequest, readSignedAuthRequest, signAuthTokenRequest } from '@/lib/ksef/xades'
import { testKsefConnection } from '@/lib/ksef/test-connection'
import { encryptKsefToken, ksefTokenPublicKey } from '@/lib/ksef/token-crypto'
import { sleep } from '@/lib/utils'
import { safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

const KSEF_BASE = ksefApiBase()
/** Czas życia wyzwania w KSeF: 10 minut */
export const CHALLENGE_TTL_MS = 10 * 60 * 1000
/** Ile czekamy na KSeF po wysłaniu podpisu (podpis kwalifikowany: sprawdzanie OCSP/CRL) */
const AUTH_TTL_MS = 20 * 60 * 1000
/** Opis uprawnień, które „Połącz z KSeF” nadawał do 3.12.2026 (osobie z PESEL-em / podmiotowi) – po nim je usuwamy */
export const LEGACY_GRANT_DESCRIPTION = `${KSEF_GRANT_TARGET.office} – biuro: przeglądanie i wystawianie faktur`

// ───────────── zaszyfrowany stan ─────────────

export type ConnectState =
  | {
      v: 1
      step: 'challenge'
      companyId: string
      nip: string
      challenge: string
      timestampMs: number
      exp: number
      forMe?: boolean
      manage?: boolean
    }
  | {
      v: 1
      step: 'auth'
      companyId: string
      nip: string
      ref: string
      authToken: string
      method: string
      exp: number
      secret?: string
      /** certyfikat KSeF klienta (logowanie certyfikatem) – zapisujemy go zamiast tworzyć token */
      cert?: { certPem: string; keyPem: string; password: string }
      forMe?: boolean
      manage?: boolean
    }

// Klucz do zaszyfrowania stanu logowania KSeF (ważny kilka minut). Kolejne zmienne to zapas na środowiska
// bez KSEF_ENCRYPTION_KEY: każda z nich jest sekretem serwera (Vercel, Sensitive), a klucz to ich skrót
// SHA-256 z osobnym prefiksem, więc sam sekret nigdy nie jest używany ani pokazywany wprost.
function stateKey(): Buffer {
  const secret = process.env.KSEF_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Brak sekretu serwera do zabezpieczenia logowania KSeF')
  return createHash('sha256').update(`ksef-connect-state:${secret}`).digest()
}

export function sealState(state: ConnectState): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', stateKey(), iv)
  const enc = Buffer.concat([c.update(JSON.stringify(state), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')
}

export function openState(sealed: unknown, now = Date.now()): ConnectState | null {
  if (typeof sealed !== 'string' || sealed.length > 24000) return null
  try {
    const raw = Buffer.from(sealed, 'base64url')
    const d = createDecipheriv('aes-256-gcm', stateKey(), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    const json = Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
    const s = JSON.parse(json) as ConnectState
    if (s?.v !== 1 || typeof s.exp !== 'number' || s.exp < now) return null
    return s
  } catch {
    return null
  }
}

// ───────────── błędy KSeF po polsku ─────────────

export class ConnectError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function ksefErrorText(e: any): string {
  const d = e?.response?.data
  const ex = d?.exception?.exceptionDetailList?.[0]
  const parts = [ex?.exceptionDescription, ...(Array.isArray(ex?.details) ? ex.details : [])].filter(Boolean)
  if (parts.length) return parts.join(' – ')
  if (d?.title || d?.detail) return [d.title, d.detail].filter(Boolean).join(' – ')
  return e?.message || 'nieznany błąd'
}

/** Komunikat dla klienta przy nieudanym logowaniu (status z GET /auth/{ref}) */
export function authFailureMessage(code: number, details: string[] = []): string {
  const d = details.filter(Boolean).join(', ')
  switch (code) {
    case 415:
      return 'KSeF przyjął podpis, ale ta osoba nie ma uprawnień do tej firmy. Przy JDG podpisz Profilem Zaufanym właściciela firmy. Przy spółce podpisuje osoba zgłoszona w KSeF na formularzu ZAW-FA (albo pieczęć firmy).'
    case 450:
      return `Nieprawidłowy token albo wyzwanie${d ? ` (${d})` : ''}. Wygeneruj nowy plik albo sprawdź token i spróbuj ponownie.`
    case 460:
      return `KSeF odrzucił certyfikat podpisu${d ? ` (${d})` : ''}. Sprawdź, czy podpis jest ważny, albo użyj Profilu Zaufanego.`
    case 470:
    case 480:
      return `KSeF zablokował logowanie${d ? ` (${d})` : ''}.`
    case 550:
      return 'KSeF przerwał logowanie po swojej stronie. Spróbuj ponownie za chwilę.'
    default:
      return `Logowanie do KSeF nieudane (kod ${code}${d ? `: ${d}` : ''}).`
  }
}

// ───────────── krok 1: wyzwanie i plik do podpisu ─────────────

/** forMe: „Mój token KSeF” – osoba tworzy token dla siebie (user_token), a nie token firmy */
export async function startConnect(companyId: string, nip: string, forMe = false, manage = false) {
  if (!/^\d{10}$/.test(nip)) throw new ConnectError('Firma nie ma poprawnego NIP')
  const { data } = await ksefHttp.post(`${KSEF_BASE}/auth/challenge`, {}, { headers: { Accept: 'application/json' } })
  const challenge = String(data?.challenge ?? '')
  const timestampMs = Number(data?.timestampMs ?? Date.parse(data?.timestamp))
  const xml = buildAuthTokenRequest(challenge, nip)
  const exp = Date.now() + CHALLENGE_TTL_MS - 15_000
  const state = sealState({
    v: 1,
    step: 'challenge',
    companyId,
    nip,
    challenge,
    timestampMs,
    exp,
    ...(forMe ? { forMe: true } : {}),
    ...(manage ? { manage: true } : {}),
  })
  return { state, xml, fileName: `KSeF-logowanie-${nip}.xml`, expiresAt: new Date(exp).toISOString() }
}

function requireChallenge(sealed: unknown, companyId: string) {
  const st = openState(sealed)
  if (!st || st.step !== 'challenge') {
    throw new ConnectError(
      'Plik do podpisu wygasł (KSeF daje na podpis 10 minut). Pobierz nowy plik i podpisz go jeszcze raz.',
      410,
    )
  }
  if (st.companyId !== companyId) throw new ConnectError('Ten plik dotyczy innej firmy', 403)
  return st
}

function authState(
  st: { companyId: string; nip: string; forMe?: boolean; manage?: boolean },
  data: any,
  method: string,
  secret?: string,
  cert?: { certPem: string; keyPem: string; password: string },
) {
  const ref = String(data?.referenceNumber ?? '')
  const authToken = String(data?.authenticationToken?.token ?? '')
  if (!ref || !authToken) throw new ConnectError('KSeF nie zwrócił numeru operacji logowania', 502)
  return sealState({
    v: 1,
    step: 'auth',
    companyId: st.companyId,
    nip: st.nip,
    ref,
    authToken,
    method,
    exp: Date.now() + AUTH_TTL_MS,
    ...(secret ? { secret } : {}),
    ...(cert ? { cert } : {}),
    ...(st.forMe ? { forMe: true } : {}),
    ...(st.manage ? { manage: true } : {}),
  })
}

// ───────────── krok 2: podpisany plik / token / certyfikat ─────────────

export async function submitSignedXml(sealed: unknown, companyId: string, signed: Buffer) {
  const st = requireChallenge(sealed, companyId)
  if (!signed.length || signed.length > 2_000_000) throw new ConnectError('Wgraj podpisany plik XML (do 2 MB)')
  const info = readSignedAuthRequest(signed.toString('utf8'))
  if (!info.challenge)
    throw new ConnectError(
      'To nie jest plik logowania do KSeF. Wgraj plik pobrany z tego okna, podpisany Profilem Zaufanym albo podpisem kwalifikowanym (format XAdES).',
    )
  if (!info.signed)
    throw new ConnectError(
      'Plik nie ma podpisu. Podpisz go Profilem Zaufanym na gov.pl albo podpisem kwalifikowanym (XAdES) i wgraj podpisany plik.',
    )
  if (info.challenge !== st.challenge)
    throw new ConnectError('To plik z wcześniejszej próby. Wgraj plik pobrany ostatnio albo pobierz nowy.', 409)
  if (info.nip !== st.nip)
    throw new ConnectError(`Plik dotyczy innego NIP (${info.nip ?? 'brak'}), a firma ma NIP ${st.nip}.`, 409)
  try {
    const { data } = await ksefHttp.post(`${KSEF_BASE}/auth/xades-signature`, signed, {
      headers: { 'Content-Type': 'application/xml', Accept: 'application/json' },
      maxBodyLength: 3_000_000,
    })
    return { state: authState(st, data, 'signature') }
  } catch (e: any) {
    if (e instanceof ConnectError) throw e
    throw new ConnectError(`KSeF nie przyjął podpisanego pliku: ${ksefErrorText(e)}`, 422)
  }
}

async function tokenEncryptionKey() {
  try {
    return await ksefTokenPublicKey()
  } catch (e: any) {
    throw new ConnectError(e?.message || 'KSeF nie udostępnił klucza do szyfrowania tokenów. Spróbuj później.', 502)
  }
}

export { encryptKsefToken }

export async function submitKsefToken(sealed: unknown, companyId: string, token: string) {
  const st = requireChallenge(sealed, companyId)
  const t = String(token ?? '').trim()
  if (t.length < 20 || t.length > 1000 || /\s/.test(t)) throw new ConnectError('Wklej cały token KSeF (bez spacji)')
  try {
    const encryptedToken = encryptKsefToken(t, st.timestampMs, await tokenEncryptionKey())
    const { data } = await ksefHttp.post(
      `${KSEF_BASE}/auth/ksef-token`,
      { challenge: st.challenge, contextIdentifier: { type: 'Nip', value: st.nip }, encryptedToken },
      { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } },
    )
    // Wklejony token zostaje tokenem firmy (zapis po udanym logowaniu, w kroku 3)
    return { state: authState(st, data, 'token', t) }
  } catch (e: any) {
    if (e instanceof ConnectError) throw e
    throw new ConnectError(`KSeF nie przyjął tokena: ${ksefErrorText(e)}`, 422)
  }
}

export async function submitCertificate(
  sealed: unknown,
  companyId: string,
  certPem: string,
  keyPem: string,
  password: string,
) {
  const st = requireChallenge(sealed, companyId)
  if (!/BEGIN CERTIFICATE/.test(certPem) && !/^[A-Za-z0-9+/=\s]{200,}$/.test(certPem)) {
    throw new ConnectError('Wgraj plik certyfikatu KSeF (.crt / .pem)')
  }
  if (!/PRIVATE KEY/.test(keyPem)) throw new ConnectError('Wgraj plik klucza prywatnego (.key / .pem)')
  let signed: string
  try {
    signed = signAuthTokenRequest(buildAuthTokenRequest(st.challenge, st.nip), certPem, keyPem, password)
  } catch (e: any) {
    throw new ConnectError(
      /bad decrypt|passphrase|decrypt/i.test(String(e?.message))
        ? 'Złe hasło do klucza prywatnego'
        : 'Nie da się odczytać klucza prywatnego (obsługiwane klucze EC i RSA w PEM)',
    )
  }
  try {
    const { data } = await ksefHttp.post(`${KSEF_BASE}/auth/xades-signature`, signed, {
      headers: { 'Content-Type': 'application/xml', Accept: 'application/json' },
    })
    // Certyfikat zapisujemy (zaszyfrowany) po udanym logowaniu – działa do końca swojej ważności, bez tokena
    return { state: authState(st, data, 'certificate', undefined, { certPem: toPem(certPem), keyPem, password }) }
  } catch (e: any) {
    throw new ConnectError(`KSeF nie przyjął certyfikatu: ${ksefErrorText(e)}`, 422)
  }
}

/** Certyfikat jako PEM (plik może być PEM albo samym base64 DER) */
export function toPem(cert: string): string {
  if (/BEGIN CERTIFICATE/.test(cert)) return cert.trim()
  const b64 = cert.replace(/\s+/g, '')
  return `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g)?.join('\n') ?? b64}\n-----END CERTIFICATE-----`
}

/** Data końca ważności certyfikatu (ISO) albo null */
export function certValidUntil(certPem: string): string | null {
  try {
    return new Date(new X509Certificate(certPem).validTo).toISOString()
  } catch {
    return null
  }
}

/** Uprawnienia z tokenu dostępu KSeF (pole „per” w JWT) */
export function jwtPermissions(accessToken: string): string[] {
  try {
    const d = JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8'))
    const raw = d?.per ?? d?.pec ?? '[]'
    const list = Array.isArray(raw) ? raw : JSON.parse(raw)
    const out = Array.isArray(list) ? list.map(String) : []
    return out.includes('Owner') ? Array.from(new Set([...out, 'InvoiceRead', 'InvoiceWrite'])) : out
  } catch {
    return []
  }
}

// ───────────── krok 3: status, token firmy, sprawdzenie ─────────────

export type ConnectStatus =
  | { done: false; pending: true; message: string }
  | {
      done: true
      connected: boolean
      tokenSaved: boolean
      message: string
      canReceiveInvoices?: boolean
      canSendInvoices?: boolean
      tokenValidUntil?: string | null
      oldGrantsRemoved?: number
    }

export type ManageStatus = {
  done: true
  connected: true
  tokenSaved: boolean
  manage: true
  grants: any[]
  revoked: { removed: string[]; failed: { id: string; error: string }[] } | null
  message: string
}

/** Kto uruchomił „Połącz z KSeF” (zalogowana osoba albo klient z linku) */
export interface ConnectActor {
  id: string | null
  name: string | null
}

const DAY_MS = 24 * 60 * 60 * 1000
/** Token firmy: prosimy o najdłuższą ważność (rev2, w PROD od 1.01.2027: do 365 dni) – zapisujemy validTo z KSeF */
const TOKEN_VALID_DAYS = 364
/**
 * Tokeny ze starego endpointu (/tokens, przed rev2) nie mają w KSeF daty ważności. Ograniczają je tylko przepisy:
 * rozporządzenie MF (Dz.U. 2026 poz. 1771) – tokeny wygenerowane przed 1.01.2027 działają do 30.11.2027. Zapisujemy tę datę jako „Ważny do” (koniec dnia w Polsce).
 */
export const LEGACY_TOKEN_VALID_UNTIL = '2027-11-30T22:59:59.000Z'
/** Token ze starego endpointu: wytworzony przed 1.01.2027 – do 30.11.2027, później 90 dni (Dz.U. 2026 poz. 1771). */
export function legacyTokenValidUntil(created = new Date()): string {
  return created < new Date('2026-12-31T23:00:00.000Z')
    ? LEGACY_TOKEN_VALID_UNTIL
    : new Date(created.getTime() + 90 * DAY_MS).toISOString()
}

export function tokenDescription(d = new Date()): string {
  return `MiSK – pobieranie i wystawianie faktur (${todayInCountry(d)})`
}

/** Uprawnienie nadane kiedyś przez „Połącz z KSeF” (osobie z PESEL-em albo podmiotowi) – opis zaczyna się nazwą biura */
export function isOldMiskGrant(p: { description?: string | null }): boolean {
  const d = String(p?.description ?? '')
  return d === LEGACY_GRANT_DESCRIPTION || d.startsWith(`${KSEF_GRANT_TARGET.office} – biuro`)
}

function tokenStatus(data: any): string {
  const s = data?.status
  return String(typeof s === 'object' && s ? (s.code ?? s.rawCode ?? '') : (s ?? ''))
}

type GeneratedToken =
  | { ok: true; token: string; ref: string; validTo: string; permissions: string[]; active: boolean }
  | { ok: false; message: string }

/**
 * Nowy token KSeF na NIP firmy, wygenerowany w sesji właściciela (Profil Zaufany / podpis / certyfikat – wtedy KSeF
 * nie wymaga zatwierdzenia). Najpierw przeglądanie + wystawianie; gdy osoba nie może dać wystawiania – samo przeglądanie.
 */
export async function generateCompanyToken(accessToken: string): Promise<GeneratedToken> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const description = tokenDescription()
  let lastError: unknown
  // Przeglądanie uprawnień – żeby właściciel widział w MiSK, kto ma jakie uprawnienia w KSeF (bez prawa ich zmiany)
  for (const permissions of [
    ['InvoiceRead', 'InvoiceWrite', 'CredentialsRead'],
    ['InvoiceRead', 'InvoiceWrite'],
    ['InvoiceRead'],
  ]) {
    let data: any
    let rev2 = true
    const validTo = new Date(Date.now() + TOKEN_VALID_DAYS * DAY_MS).toISOString()
    try {
      ;({ data } = await ksefHttp.post(`${KSEF_BASE}/tokens/rev2`, { permissions, description, validTo }, { headers }))
    } catch (e: any) {
      const st = Number(e?.response?.status)
      if (st !== 404 && st !== 405) {
        lastError = e
        continue
      }
      rev2 = false
      try {
        ;({ data } = await ksefHttp.post(`${KSEF_BASE}/tokens`, { permissions, description }, { headers }))
      } catch (e2) {
        lastError = e2
        continue
      }
    }
    const token = String(data?.token ?? '')
    const ref = String(data?.referenceNumber ?? '')
    if (!token || !ref) {
      lastError = new Error('KSeF nie zwrócił tokena')
      continue
    }
    // Token działa dopiero po statusie Active (zwykle kilka sekund)
    let active = false
    let until = rev2 ? validTo : legacyTokenValidUntil()
    const deadline = Date.now() + 30_000
    while (Date.now() < deadline) {
      await sleep(2000)
      try {
        const { data: st } = await ksefHttp.get(
          `${KSEF_BASE}/tokens${rev2 ? '/rev2' : ''}/${encodeURIComponent(ref)}`,
          {
            headers,
          },
        )
        const code = tokenStatus(st)
        if (st?.validTo) until = new Date(st.validTo).toISOString()
        if (code === 'Active' || code === 'NotYetActive') {
          active = true
          break
        }
        if (code && code !== 'Pending') return { ok: false, message: `KSeF nie aktywował tokena (status ${code})` }
      } catch {
        /* spróbujemy jeszcze raz */
      }
    }
    return { ok: true, token, ref, validTo: until, permissions, active }
  }
  return { ok: false, message: ksefErrorText(lastError) }
}

/** Ważność tokena, którym klient się zalogował (KSeF zwraca wtedy tylko ten jeden token) */
export async function usedTokenValidTo(accessToken: string): Promise<string | null> {
  try {
    const { data } = await ksefHttp.get(`${KSEF_BASE}/tokens/rev2`, {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      params: { pageSize: 10 },
    })
    const t = (data?.tokens ?? [])[0]
    return t?.validTo ? new Date(t.validTo).toISOString() : null
  } catch (e: any) {
    // Przed rev2 (PROD do 31.12.2026) KSeF nie zna daty ważności tokena – obowiązuje termin z przepisów
    const st = Number(e?.response?.status)
    return st === 404 || st === 405 ? LEGACY_TOKEN_VALID_UNTIL : null
  }
}

/** Usuwa w KSeF stare uprawnienia nadane przez MiSK (osobie z PESEL-em / podmiotowi). Wymaga zarządzania uprawnieniami. */
export async function revokeOldMiskGrants(accessToken: string): Promise<{ removed: number; failed: number }> {
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  }
  const found: { id: string }[] = []
  try {
    for (let page = 0; page < 5; page++) {
      const { data } = await ksefHttp.post(
        `${KSEF_BASE}/permissions/query/persons/grants`,
        { queryType: 'PermissionsInCurrentContext', permissionState: 'Active' },
        { headers, params: { pageOffset: page, pageSize: 100 } },
      )
      for (const p of data?.permissions ?? []) if (p?.id && isOldMiskGrant(p)) found.push({ id: String(p.id) })
      if (!data?.hasMore) break
    }
  } catch {
    return { removed: 0, failed: 0 }
  }
  let removed = 0
  let failed = 0
  for (const p of found) {
    try {
      await ksefHttp.delete(`${KSEF_BASE}/permissions/common/grants/${encodeURIComponent(p.id)}`, { headers })
      removed++
    } catch {
      failed++
    }
  }
  return { removed, failed }
}

/**
 * Zapis tokena (zaszyfrowany): token firmy albo token osoby (forMe). Poprzednie tokeny tego samego rodzaju
 * (firmy / tej osoby w tej firmie) odwołujemy, a te z „Połącz z KSeF” unieważniamy też w KSeF.
 */
async function saveToken(
  kind: 'company_token' | 'user_token',
  companyId: string,
  nip: string,
  actor: ConnectActor,
  secret: StoredSecret,
  p: { read: boolean; write: boolean; validUntil: string | null; clientAccess: string },
): Promise<string | null> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('ksef_credentials')
    .select('id, encrypted')
    .eq('kind', kind)
    .eq('company_id', companyId)
    .is('revoked_at', null)
  if (kind === 'user_token') q = q.eq('user_id', String(actor.id))
  const { data: prev } = await readLogged(q)
  const { data: row, error } = await supabase
    .from('ksef_credentials')
    .insert({
      kind,
      company_id: companyId,
      user_id: actor.id,
      user_name: actor.name,
      nip,
      encrypted: sealSecret(secret),
      can_read: p.read,
      can_write: p.write,
      valid_until: p.validUntil,
    })
    .select('id')
    .single()
  // Dotąd błąd zapisu ginął, a stary token był już cofnięty: firma zostawała bez dostępu do KSeF bez komunikatu
  if (error || !row) throw new ConnectError('Nie udało się zapisać dostępu do KSeF. Spróbuj jeszcze raz.', 500)
  for (const r of prev ?? []) {
    const s = openSecret(String(r.encrypted))
    if (s?.type === 'token' && s.ref && (secret.type !== 'token' || s.ref !== secret.ref)) {
      ksefHttp
        .delete(`${KSEF_BASE}/tokens/${encodeURIComponent(s.ref)}`, {
          headers: { Authorization: `Bearer ${p.clientAccess}` },
        })
        .catch(() => {})
    }
  }
  const now = new Date().toISOString()
  if (prev?.length)
    await supabase
      .from('ksef_credentials')
      .update({ revoked_at: now })
      .in(
        'id',
        prev.map(r => r.id),
      )
  // Pobieranie od teraz bez starego dostępu z pamięci (mógł pochodzić z certyfikatu platformy)
  if (kind === 'company_token')
    await supabase
      .from('ksef_integrations')
      .update({ access_token: null, refresh_token: null, token_valid_until: null })
      .eq('company_id', companyId)
  return String(row.id)
}

/** Logowanie „Uprawnienia w KSeF” w firmie bez aktywnego tokenu firmy: tworzy i zapisuje token firmy. Błąd nie przerywa podglądu uprawnień. */
async function saveTokenIfMissing(
  companyId: string,
  nip: string,
  actor: ConnectActor,
  clientAccess: string,
): Promise<boolean> {
  try {
    const { data: existing } = await readChecked(
      createServiceRoleClient()
        .from('ksef_credentials')
        .select('id')
        .eq('kind', 'company_token')
        .eq('company_id', companyId)
        .is('revoked_at', null)
        .limit(1),
    )
    if (existing?.length) return false
    const gen = await generateCompanyToken(clientAccess)
    if (!gen.ok) return false
    const id = await saveToken(
      'company_token',
      companyId,
      nip,
      actor,
      { type: 'token', token: gen.token, ref: gen.ref },
      {
        read: gen.permissions.includes('InvoiceRead'),
        write: gen.permissions.includes('InvoiceWrite'),
        validUntil: gen.validTo,
        clientAccess,
      },
    )
    return !!id
  } catch (e: any) {
    console.error('[KSeF manage] zapis tokenu firmy', e?.message)
    return false
  }
}

const plDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(APP_LOCALE, { timeZone: APP_TIME_ZONE }) : ''

/** Sprawdza logowanie klienta; po sukcesie tworzy token firmy, usuwa stare uprawnienia MiSK i testuje połączenie tokenem */
export async function checkConnect(
  sealed: unknown,
  companyId: string,
  actor: ConnectActor = { id: null, name: null },
  opts: { revokeIds?: string[] } = {},
): Promise<ConnectStatus | ManageStatus> {
  const st = openState(sealed)
  if (!st || st.step !== 'auth') throw new ConnectError('Logowanie wygasło. Zacznij od nowa.', 410)
  if (st.companyId !== companyId) throw new ConnectError('To logowanie dotyczy innej firmy', 403)

  const authHeaders = { Authorization: `Bearer ${st.authToken}`, Accept: 'application/json' }
  let code: number
  let details: string[] = []
  try {
    const { data } = await ksefHttp.get(`${KSEF_BASE}/auth/${encodeURIComponent(st.ref)}`, { headers: authHeaders })
    code = Number(data?.status?.code)
    details = Array.isArray(data?.status?.details) ? data.status.details : []
  } catch (e: any) {
    throw new ConnectError(`Nie udało się sprawdzić logowania w KSeF: ${ksefErrorText(e)}`, 502)
  }
  if (code === 100) {
    return {
      done: false,
      pending: true,
      message:
        st.method === 'signature'
          ? 'KSeF sprawdza podpis (przy podpisie kwalifikowanym może to potrwać kilka minut)…'
          : 'KSeF sprawdza dane logowania…',
    }
  }
  if (code !== 200) throw new ConnectError(authFailureMessage(code, details), 422)

  // Dostęp klienta – tylko na czas utworzenia tokena firmy
  let clientAccess: string
  let perms: string[] = []
  try {
    const { data } = await ksefHttp.post(`${KSEF_BASE}/auth/token/redeem`, {}, { headers: authHeaders })
    clientAccess = String(data?.accessToken?.token ?? '')
    perms = jwtPermissions(clientAccess)
  } catch (e: any) {
    throw new ConnectError(`Logowanie udane, ale KSeF nie wydał dostępu: ${ksefErrorText(e)}. Zacznij od nowa.`, 502)
  }

  const endSession = () =>
    ksefHttp
      .delete(`${KSEF_BASE}/auth/sessions/current`, { headers: { Authorization: `Bearer ${clientAccess}` } })
      .catch(() => {})

  // „Uprawnienia w KSeF”: właściciel loguje się, żeby zobaczyć (i ewentualnie odebrać) uprawnienia – nic nie zapisujemy
  if (st.manage) {
    try {
      const revoked = opts.revokeIds?.length ? await revokeGrants(clientAccess, opts.revokeIds) : null
      const raw = await fetchGrants(clientAccess)
      // Firma bez zapisanego tokenu: przy okazji tego logowania zapisujemy token firmy, żeby właściciel nie podpisywał się drugi raz
      const tokenSaved = await saveTokenIfMissing(companyId, st.nip, actor, clientAccess)
      const base = revoked
        ? `Odebrano w KSeF ${revoked.removed.length} uprawnienie(a)${revoked.failed.length ? `, nie udało się ${revoked.failed.length}: ${revoked.failed[0].error}` : ''}.`
        : 'Pobrano uprawnienia z KSeF.'
      return {
        done: true,
        connected: true,
        tokenSaved,
        manage: true,
        grants: raw,
        revoked,
        message: tokenSaved
          ? `${base} Firma nie miała połączenia z KSeF – zapisaliśmy też token firmy, więc jest już połączona.`
          : base,
      }
    } catch (e: any) {
      throw new ConnectError(
        `KSeF nie pokazał uprawnień: ${ksefErrorText(e)}. Zaloguj się jako właściciel albo osoba z prawem zarządzania uprawnieniami.`,
        422,
      )
    } finally {
      await endSession()
    }
  }

  // 1. Dostęp firmy: certyfikat klienta (zapisany wprost), token wklejony przez klienta albo nowy token z jego sesji
  let secret: StoredSecret
  let read: boolean
  let write: boolean
  let validUntil: string | null
  let activeNow = true
  if (st.method === 'certificate' && st.cert) {
    secret = { type: 'certificate', ...st.cert }
    read = perms.length ? perms.includes('InvoiceRead') : true
    write = perms.length ? perms.includes('InvoiceWrite') : true
    validUntil = certValidUntil(st.cert.certPem)
  } else if (st.method === 'token' && st.secret) {
    secret = { type: 'token', token: st.secret }
    read = perms.length ? perms.includes('InvoiceRead') : true
    write = perms.length ? perms.includes('InvoiceWrite') : true
    validUntil = await usedTokenValidTo(clientAccess)
  } else {
    const gen = await generateCompanyToken(clientAccess)
    if (!gen.ok) {
      await endSession()
      throw new ConnectError(
        `Logowanie udane, ale KSeF nie utworzył tokena firmy (${gen.message}). Sprawdź, czy osoba, która się zalogowała, może zarządzać firmą w KSeF, albo wygeneruj token w portalu KSeF (${KSEF_PORTAL_URL}) i wklej go w zakładce „Token KSeF”.`,
        422,
      )
    }
    secret = { type: 'token', token: gen.token, ref: gen.ref }
    read = gen.permissions.includes('InvoiceRead')
    write = gen.permissions.includes('InvoiceWrite')
    validUntil = gen.validTo
    activeNow = gen.active
  }

  const isCert = secret.type === 'certificate'
  const until = validUntil ? ` ${isCert ? 'Certyfikat' : 'Token'} jest ważny do ${plDate(validUntil)}.` : ''

  // „Mój token KSeF”: token tej osoby w firmie – bez usuwania uprawnień i bez testu pobierania firmy
  if (st.forMe) {
    const id = await saveToken('user_token', companyId, st.nip, actor, secret, {
      read,
      write,
      validUntil,
      clientAccess,
    })
    await endSession()
    if (!id) throw new ConnectError('Dostęp utworzony, ale nie udało się go zapisać. Spróbuj ponownie.', 500)
    return {
      done: true,
      connected: true,
      tokenSaved: true,
      tokenValidUntil: validUntil,
      canReceiveInvoices: read,
      canSendInvoices: write,
      message: write
        ? `Gotowe. Masz własny ${isCert ? 'certyfikat' : 'token'} KSeF w tej firmie – faktury, które wyślesz, KSeF zapisze na Ciebie.${until}`
        : `${isCert ? 'Certyfikat' : 'Token'} zapisany, ale bez prawa wystawiania faktur – nie wyślesz nim faktury. Poproś właściciela o uprawnienie „Wystawianie faktur” w KSeF i połącz się jeszcze raz.${until}`,
    }
  }

  // 2. Stare uprawnienia nadane przez MiSK (PESEL / podmiot) – już niepotrzebne
  const old = await revokeOldMiskGrants(clientAccess)

  const savedId = await saveToken('company_token', companyId, st.nip, actor, secret, {
    read,
    write,
    validUntil,
    clientAccess,
  })
  await endSession()
  if (!savedId) throw new ConnectError('Dostęp firmy utworzony, ale nie udało się go zapisać. Spróbuj ponownie.', 500)

  // 3. Sprawdzenie połączenia tokenem firmy (nowy token czasem potrzebuje chwili)
  let test = await testKsefConnection(companyId)
  for (let i = 0; i < 2 && !test.body.success; i++) {
    await sleep(activeNow ? 4000 : 8000)
    test = await testKsefConnection(companyId)
  }
  const removedNote = old.removed
    ? ` Usunęliśmy też ${old.removed} stare uprawnienie(a) nadane wcześniej przez MiSK.`
    : ''
  const scope = (test.body.success ? test.body.canSendInvoices : write)
    ? 'pobierać i wysyłać faktury'
    : 'pobierać faktury (bez wysyłki – osoba nie mogła dać uprawnienia do wystawiania)'
  if (test.body.success) {
    await createServiceRoleClient()
      .from('ksef_credentials')
      .update({ can_read: !!test.body.canReceiveInvoices, can_write: !!test.body.canSendInvoices })
      .eq('id', savedId)
    return {
      done: true,
      connected: true,
      tokenSaved: true,
      message: `Gotowe. Firma ma własny ${isCert ? 'certyfikat' : 'token'} KSeF i może ${scope}.${until}${removedNote}`,
      canReceiveInvoices: test.body.canReceiveInvoices,
      canSendInvoices: test.body.canSendInvoices,
      tokenValidUntil: validUntil,
      oldGrantsRemoved: old.removed,
    }
  }
  return {
    done: true,
    connected: false,
    tokenSaved: true,
    tokenValidUntil: validUntil,
    oldGrantsRemoved: old.removed,
    message: `${isCert ? 'Certyfikat firmy zapisany, ale KSeF jeszcze nie potwierdził połączenia' : 'Token firmy zapisany, ale KSeF jeszcze go aktywuje'}. Za minutę kliknij „Testuj połączenie z KSeF”.${until}${removedNote}`,
  }
}

// ───────────── wspólna obsługa żądań (zalogowany i link dla klienta) ─────────────

export async function runConnectAction(
  body: any,
  companyId: string,
  nip: string,
  actor: ConnectActor = { id: null, name: null },
  opts: { forMe?: boolean; manage?: boolean } = {},
): Promise<{ status: number; body: Record<string, any> }> {
  try {
    const action = String(body?.action ?? '')
    const forMe = !!opts.forMe
    const manage = !!opts.manage
    if (forMe && !actor.id) return { status: 403, body: { error: 'Własny token KSeF dodaje zalogowana osoba' } }
    if (action === 'start') return { status: 200, body: await startConnect(companyId, nip, forMe, manage) }
    // Stan z jednego trybu (token firmy / mój token) nie przechodzi do drugiego
    const st = openState(body?.state)
    if (st && (!!st.forMe !== forMe || !!st.manage !== manage))
      return { status: 403, body: { error: 'To logowanie dotyczy innego rodzaju połączenia. Zacznij od nowa.' } }
    if (action === 'submit_signed') {
      const b64 = String(body?.file_base64 ?? '')
      return { status: 200, body: await submitSignedXml(body?.state, companyId, Buffer.from(b64, 'base64')) }
    }
    if (action === 'submit_token')
      return { status: 200, body: await submitKsefToken(body?.state, companyId, body?.token) }
    if (action === 'submit_certificate') {
      return {
        status: 200,
        body: await submitCertificate(
          body?.state,
          companyId,
          String(body?.certificate ?? ''),
          String(body?.private_key ?? ''),
          String(body?.password ?? ''),
        ),
      }
    }
    if (action === 'status')
      return {
        status: 200,
        body: await checkConnect(body?.state, companyId, actor, {
          revokeIds: Array.isArray(body?.revoke_ids)
            ? body.revoke_ids.map(String).filter((x: string) => /^[A-Za-z0-9-]{1,100}$/.test(x))
            : [],
        }),
      }
    return { status: 400, body: { error: 'Nieznana akcja' } }
  } catch (e: any) {
    if (e instanceof ConnectError) return { status: e.status, body: { error: safeErrorText(e.message) } }
    console.error('[KSeF connect]', e?.message)
    return { status: 502, body: { error: `Błąd połączenia z KSeF: ${ksefErrorText(e)}` } }
  }
}
