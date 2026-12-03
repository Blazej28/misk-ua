/**
 * „Połącz z KSeF” – klient loguje się do KSeF swoją tożsamością (Profil Zaufany, podpis
 * kwalifikowany, token KSeF albo certyfikat KSeF), a serwer od razu nadaje w KSeF
 * uprawnienia biuru: podmiotowi (NIP V-Task) albo osobie z PESEL-em (lib/ksef/grant-target.ts). Klient nie musi
 * nic klikać w portalu KSeF.
 *
 * Przebieg:
 *  1. start   – wyzwanie z KSeF i niepodpisany XML AuthTokenRequest dla NIP firmy,
 *  2. submit  – podpisany XML (albo token / certyfikat) idzie do KSeF,
 *  3. status  – odpytywanie KSeF; po sukcesie: tokeny klienta → nadanie uprawnień →
 *               sprawdzenie połączenia naszym certyfikatem → koniec sesji klienta.
 *
 * Tokeny klienta nie są nigdzie zapisywane. Stan między krokami jedzie do przeglądarki
 * jako zaszyfrowany i podpisany pakiet (AES-256-GCM, klucz z sekretu serwera).
 */
import axios from 'axios'
import { constants, createCipheriv, createDecipheriv, createHash, publicEncrypt, randomBytes, X509Certificate } from 'crypto'
import { KSEF_ENTITY_ACTIVE, KSEF_ENTITY_TARGET, KSEF_GRANT_TARGET, KSEF_PORTAL_URL } from '@/lib/ksef/grant-target'
import { KSEF_GRANT_KIND, KSEF_GRANT_PESEL } from '@/lib/ksef/grant-target-server'
import { ksefCredentials } from '@/lib/ksef/ksef-client'
import { buildAuthTokenRequest, readSignedAuthRequest, signAuthTokenRequest } from '@/lib/ksef/xades'
import { testKsefConnection } from '@/lib/ksef/test-connection'

const KSEF_BASE = 'https://api.ksef.mf.gov.pl/v2'
/** Czas życia wyzwania w KSeF: 10 minut */
export const CHALLENGE_TTL_MS = 10 * 60 * 1000
/** Ile czekamy na KSeF po wysłaniu podpisu (podpis kwalifikowany: sprawdzanie OCSP/CRL) */
const AUTH_TTL_MS = 20 * 60 * 1000
export const GRANT_PERMISSIONS = ['InvoiceRead', 'InvoiceWrite'] as const
export const GRANT_DESCRIPTION = `${KSEF_GRANT_TARGET.office} – biuro: przeglądanie i wystawianie faktur`

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// ───────────── zaszyfrowany stan ─────────────

export type ConnectState =
  | { v: 1; step: 'challenge'; companyId: string; nip: string; challenge: string; timestampMs: number; exp: number }
  | { v: 1; step: 'auth'; companyId: string; nip: string; ref: string; authToken: string; method: string; exp: number }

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
  if (typeof sealed !== 'string' || sealed.length > 8000) return null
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

export async function startConnect(companyId: string, nip: string) {
  if (!/^\d{10}$/.test(nip)) throw new ConnectError('Firma nie ma poprawnego NIP')
  const { data } = await axios.post(`${KSEF_BASE}/auth/challenge`, {}, { headers: { Accept: 'application/json' } })
  const challenge = String(data?.challenge ?? '')
  const timestampMs = Number(data?.timestampMs ?? Date.parse(data?.timestamp))
  const xml = buildAuthTokenRequest(challenge, nip)
  const exp = Date.now() + CHALLENGE_TTL_MS - 15_000
  const state = sealState({ v: 1, step: 'challenge', companyId, nip, challenge, timestampMs, exp })
  return { state, xml, fileName: `KSeF-logowanie-${nip}.xml`, expiresAt: new Date(exp).toISOString() }
}

function requireChallenge(sealed: unknown, companyId: string) {
  const st = openState(sealed)
  if (!st || st.step !== 'challenge') {
    throw new ConnectError('Plik do podpisu wygasł (KSeF daje na podpis 10 minut). Pobierz nowy plik i podpisz go jeszcze raz.', 410)
  }
  if (st.companyId !== companyId) throw new ConnectError('Ten plik dotyczy innej firmy', 403)
  return st
}

function authState(st: { companyId: string; nip: string }, data: any, method: string) {
  const ref = String(data?.referenceNumber ?? '')
  const authToken = String(data?.authenticationToken?.token ?? '')
  if (!ref || !authToken) throw new ConnectError('KSeF nie zwrócił numeru operacji logowania', 502)
  return sealState({ v: 1, step: 'auth', companyId: st.companyId, nip: st.nip, ref, authToken, method, exp: Date.now() + AUTH_TTL_MS })
}

// ───────────── krok 2: podpisany plik / token / certyfikat ─────────────

export async function submitSignedXml(sealed: unknown, companyId: string, signed: Buffer) {
  const st = requireChallenge(sealed, companyId)
  if (!signed.length || signed.length > 2_000_000) throw new ConnectError('Wgraj podpisany plik XML (do 2 MB)')
  const info = readSignedAuthRequest(signed.toString('utf8'))
  if (!info.challenge) throw new ConnectError('To nie jest plik logowania do KSeF. Wgraj plik pobrany z tego okna, podpisany Profilem Zaufanym albo podpisem kwalifikowanym (format XAdES).')
  if (!info.signed) throw new ConnectError('Plik nie ma podpisu. Podpisz go Profilem Zaufanym na gov.pl albo podpisem kwalifikowanym (XAdES) i wgraj podpisany plik.')
  if (info.challenge !== st.challenge) throw new ConnectError('To plik z wcześniejszej próby. Wgraj plik pobrany ostatnio albo pobierz nowy.', 409)
  if (info.nip !== st.nip) throw new ConnectError(`Plik dotyczy innego NIP (${info.nip ?? 'brak'}), a firma ma NIP ${st.nip}.`, 409)
  try {
    const { data } = await axios.post(`${KSEF_BASE}/auth/xades-signature`, signed, {
      headers: { 'Content-Type': 'application/xml', Accept: 'application/json' },
      maxBodyLength: 3_000_000,
    })
    return { state: authState(st, data, 'signature') }
  } catch (e: any) {
    if (e instanceof ConnectError) throw e
    throw new ConnectError(`KSeF nie przyjął podpisanego pliku: ${ksefErrorText(e)}`, 422)
  }
}

/** Klucz publiczny KSeF do szyfrowania tokenów (usage: KsefTokenEncryption) */
async function tokenEncryptionKey() {
  const { data } = await axios.get(`${KSEF_BASE}/security/public-key-certificates`, { headers: { Accept: 'application/json' } })
  const now = Date.now()
  const certs = (Array.isArray(data) ? data : []).filter(
    (c: any) => Array.isArray(c?.usage) && c.usage.includes('KsefTokenEncryption') && (!c.validTo || Date.parse(c.validTo) > now),
  )
  if (!certs.length) throw new ConnectError('KSeF nie udostępnił klucza do szyfrowania tokenów. Spróbuj później.', 502)
  return new X509Certificate(Buffer.from(certs[0].certificate, 'base64')).publicKey
}

export function encryptKsefToken(token: string, timestampMs: number, publicKey: Parameters<typeof publicEncrypt>[0]): string {
  return publicEncrypt(
    { key: publicKey as any, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    Buffer.from(`${token}|${timestampMs}`, 'utf8'),
  ).toString('base64')
}

export async function submitKsefToken(sealed: unknown, companyId: string, token: string) {
  const st = requireChallenge(sealed, companyId)
  const t = String(token ?? '').trim()
  if (t.length < 20 || t.length > 1000 || /\s/.test(t)) throw new ConnectError('Wklej cały token KSeF (bez spacji)')
  try {
    const encryptedToken = encryptKsefToken(t, st.timestampMs, await tokenEncryptionKey())
    const { data } = await axios.post(
      `${KSEF_BASE}/auth/ksef-token`,
      { challenge: st.challenge, contextIdentifier: { type: 'Nip', value: st.nip }, encryptedToken },
      { headers: { 'Content-Type': 'application/json', Accept: 'application/json' } },
    )
    return { state: authState(st, data, 'token') }
  } catch (e: any) {
    if (e instanceof ConnectError) throw e
    throw new ConnectError(`KSeF nie przyjął tokena: ${ksefErrorText(e)}`, 422)
  }
}

export async function submitCertificate(sealed: unknown, companyId: string, certPem: string, keyPem: string, password: string) {
  const st = requireChallenge(sealed, companyId)
  if (!/BEGIN CERTIFICATE/.test(certPem) && !/^[A-Za-z0-9+/=\s]{200,}$/.test(certPem)) {
    throw new ConnectError('Wgraj plik certyfikatu KSeF (.crt / .pem)')
  }
  if (!/PRIVATE KEY/.test(keyPem)) throw new ConnectError('Wgraj plik klucza prywatnego (.key / .pem)')
  let signed: string
  try {
    signed = signAuthTokenRequest(buildAuthTokenRequest(st.challenge, st.nip), certPem, keyPem, password)
  } catch (e: any) {
    throw new ConnectError(/bad decrypt|passphrase|decrypt/i.test(String(e?.message)) ? 'Złe hasło do klucza prywatnego' : 'Nie da się odczytać klucza prywatnego (obsługiwane klucze EC i RSA w PEM)')
  }
  try {
    const { data } = await axios.post(`${KSEF_BASE}/auth/xades-signature`, signed, {
      headers: { 'Content-Type': 'application/xml', Accept: 'application/json' },
    })
    return { state: authState(st, data, 'certificate') }
  } catch (e: any) {
    throw new ConnectError(`KSeF nie przyjął certyfikatu: ${ksefErrorText(e)}`, 422)
  }
}

// ───────────── krok 3: status, nadanie uprawnień, sprawdzenie ─────────────

export type ConnectStatus =
  | { done: false; pending: true; message: string }
  | { done: true; connected: boolean; granted: boolean; message: string; canReceiveInvoices?: boolean; canSendInvoices?: boolean }

/** Nadajemy podmiotowi (V-Task, NIP), gdy jest skonfigurowany razem z certyfikatem; inaczej osobie (PESEL) */
export function entityGrantEnabled(): boolean {
  return KSEF_ENTITY_ACTIVE && ksefCredentials().some(c => c.kind === 'entity')
}

export function grantRequest(): { url: string; body: Record<string, unknown> } {
  if (entityGrantEnabled()) {
    return {
      url: `${KSEF_BASE}/permissions/entities/grants`,
      body: {
        subjectIdentifier: { type: 'Nip', value: KSEF_ENTITY_TARGET.nip },
        permissions: GRANT_PERMISSIONS.map(type => ({ type, canDelegate: false })),
        description: GRANT_DESCRIPTION,
        subjectDetails: { fullName: KSEF_ENTITY_TARGET.name.slice(0, 90) },
      },
    }
  }
  return {
    url: `${KSEF_BASE}/permissions/persons/grants`,
    body: {
      subjectIdentifier: { type: 'Pesel', value: KSEF_GRANT_PESEL },
      permissions: [...GRANT_PERMISSIONS],
      description: GRANT_DESCRIPTION,
      subjectDetails: {
        subjectDetailsType: 'PersonByIdentifier',
        personById: { firstName: KSEF_GRANT_TARGET.firstName, lastName: KSEF_GRANT_TARGET.lastName },
      },
    },
  }
}

async function grantOfficePermissions(accessToken: string): Promise<{ ok: boolean; message?: string }> {
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', Accept: 'application/json' }
  let ref: string
  try {
    const { data } = await axios.post(grantRequest().url, grantRequest().body, { headers })
    ref = String(data?.referenceNumber ?? '')
  } catch (e: any) {
    return { ok: false, message: ksefErrorText(e) }
  }
  if (!ref) return { ok: true }
  const deadline = Date.now() + 25_000
  while (Date.now() < deadline) {
    await sleep(2000)
    try {
      const { data } = await axios.get(`${KSEF_BASE}/permissions/operations/${encodeURIComponent(ref)}`, { headers })
      const code = Number(data?.status?.code)
      if (code === 200) return { ok: true }
      if (code !== 100) {
        const det = [data?.status?.description, ...(data?.status?.details ?? [])].filter(Boolean).join(' – ')
        return { ok: false, message: code === 420 ? 'osoba, która się zalogowała, nie może nadawać uprawnień w tej firmie' : det || `kod ${code}` }
      }
    } catch (e: any) {
      return { ok: false, message: ksefErrorText(e) }
    }
  }
  // KSeF jeszcze przetwarza – sprawdzimy połączeniem
  return { ok: true }
}

/** Sprawdza logowanie klienta; po sukcesie nadaje uprawnienia i testuje nasze połączenie */
export async function checkConnect(sealed: unknown, companyId: string): Promise<ConnectStatus> {
  const st = openState(sealed)
  if (!st || st.step !== 'auth') throw new ConnectError('Logowanie wygasło. Zacznij od nowa.', 410)
  if (st.companyId !== companyId) throw new ConnectError('To logowanie dotyczy innej firmy', 403)

  const authHeaders = { Authorization: `Bearer ${st.authToken}`, Accept: 'application/json' }
  let code: number
  let details: string[] = []
  try {
    const { data } = await axios.get(`${KSEF_BASE}/auth/${encodeURIComponent(st.ref)}`, { headers: authHeaders })
    code = Number(data?.status?.code)
    details = Array.isArray(data?.status?.details) ? data.status.details : []
  } catch (e: any) {
    throw new ConnectError(`Nie udało się sprawdzić logowania w KSeF: ${ksefErrorText(e)}`, 502)
  }
  if (code === 100) {
    return {
      done: false,
      pending: true,
      message: st.method === 'signature' ? 'KSeF sprawdza podpis (przy podpisie kwalifikowanym może to potrwać kilka minut)…' : 'KSeF sprawdza dane logowania…',
    }
  }
  if (code !== 200) throw new ConnectError(authFailureMessage(code, details), 422)

  // Tokeny klienta – tylko na czas nadania uprawnień
  let clientAccess: string
  try {
    const { data } = await axios.post(`${KSEF_BASE}/auth/token/redeem`, {}, { headers: authHeaders })
    clientAccess = String(data?.accessToken?.token ?? '')
  } catch (e: any) {
    throw new ConnectError(`Logowanie udane, ale KSeF nie wydał dostępu: ${ksefErrorText(e)}. Zacznij od nowa.`, 502)
  }

  const grant = await grantOfficePermissions(clientAccess)

  // Koniec sesji klienta w KSeF – nie trzymamy jego dostępu
  axios
    .delete(`${KSEF_BASE}/auth/sessions/current`, { headers: { Authorization: `Bearer ${clientAccess}` } })
    .catch(() => {})

  // Nasze połączenie: KSeF czasem potrzebuje chwili, zanim nowe uprawnienie zadziała
  let test = await testKsefConnection(companyId)
  for (let i = 0; i < 2 && !test.body.success && test.body.noPermissions; i++) {
    await sleep(4000)
    test = await testKsefConnection(companyId)
  }
  const ok = !!test.body.success
  if (ok) {
    return {
      done: true,
      connected: true,
      granted: grant.ok,
      message: 'Gotowe. Firma jest połączona z KSeF, biuro ma dostęp do faktur.',
      canReceiveInvoices: test.body.canReceiveInvoices,
      canSendInvoices: test.body.canSendInvoices,
    }
  }
  return {
    done: true,
    connected: false,
    granted: grant.ok,
    message: grant.ok
      ? 'Uprawnienia nadane. KSeF jeszcze je zapisuje – za minutę kliknij „Testuj połączenie z KSeF”.'
      : `Logowanie udane, ale KSeF nie nadał uprawnień (${grant.message}). Można je nadać ręcznie w portalu KSeF (${KSEF_PORTAL_URL}): „Uprawnienia → Nadaj uprawnienie” → ${KSEF_GRANT_KIND}, wystawianie i przeglądanie faktur.`,
  }
}

// ───────────── wspólna obsługa żądań (zalogowany i link dla klienta) ─────────────

export async function runConnectAction(body: any, companyId: string, nip: string): Promise<{ status: number; body: Record<string, any> }> {
  try {
    const action = String(body?.action ?? '')
    if (action === 'start') return { status: 200, body: await startConnect(companyId, nip) }
    if (action === 'submit_signed') {
      const b64 = String(body?.file_base64 ?? '')
      return { status: 200, body: await submitSignedXml(body?.state, companyId, Buffer.from(b64, 'base64')) }
    }
    if (action === 'submit_token') return { status: 200, body: await submitKsefToken(body?.state, companyId, body?.token) }
    if (action === 'submit_certificate') {
      return {
        status: 200,
        body: await submitCertificate(body?.state, companyId, String(body?.certificate ?? ''), String(body?.private_key ?? ''), String(body?.password ?? '')),
      }
    }
    if (action === 'status') return { status: 200, body: await checkConnect(body?.state, companyId) }
    return { status: 400, body: { error: 'Nieznana akcja' } }
  } catch (e: any) {
    if (e instanceof ConnectError) return { status: e.status, body: { error: e.message } }
    console.error('[KSeF connect]', e?.message)
    return { status: 502, body: { error: `Błąd połączenia z KSeF: ${ksefErrorText(e)}` } }
  }
}
