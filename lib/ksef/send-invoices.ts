import { readChecked } from '@/lib/supabase/checked'
import { ksefApiBase, ksefEnvironment, ksefQrBase } from '@/lib/ksef/environment'
import { saleKsefGate } from '@/lib/approvals/server'
import { DEMO_BLOCKED_MESSAGE, isDemoCompany, isDemoRequest } from '@/lib/demo/guard'
import crypto from 'crypto'
import { type AxiosError } from 'axios'
import { ksefHttp } from '@/lib/ksef/http'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getToken } from '@/lib/ksef/sync-company'
import { sendCredentials } from '@/lib/ksef/credentials'
import { createKsefClient, fromStored } from '@/lib/ksef/ksef-client'
import { getInvoiceXml } from '@/lib/invoicing/invoice-xml'
import { FA3_SCHEMA_VERSION, FA3_SYSTEM_CODE } from '@/lib/invoicing/fa3-xml'
import { sleep } from '@/lib/utils'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'

/**
 * Wysyłka faktur wystawionych w aplikacji do KSeF 2.0 (sesja interaktywna).
 *
 * 1. Token: ten sam mechanizm co pobieranie (certyfikat XAdES z env, kontekst = NIP firmy).
 * 2. Klucz AES-256 + IV, zaszyfrowany kluczem publicznym MF (RSA-OAEP SHA-256).
 * 3. POST /sessions/online → numer sesji; POST /sessions/online/{ref}/invoices dla każdej faktury.
 * 4. Zamknięcie sesji (KSeF generuje UPO), krótkie odpytanie o status każdej faktury.
 * Dalsze sprawdzanie statusu i pobranie UPO: refreshKsefStatus().
 */

const KSEF_BASE = ksefApiBase()
export const KSEF_QR_BASE = ksefQrBase()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any

export interface SendResult {
  id: string
  number: string | null
  status: 'accepted' | 'processing' | 'rejected' | 'error'
  ksef_number?: string | null
  message?: string
}

/** Czytelny opis błędu z odpowiedzi KSeF (ExceptionResponse lub problem+json). */
export function ksefErrorMessage(e: unknown): string {
  const err = e as AxiosError<Record<string, unknown>>
  const status = err.response?.status
  const data = err.response?.data as Record<string, unknown> | undefined
  if (status === 401) return 'KSeF: sesja wygasła, spróbuj ponownie'
  if (status === 403) {
    return 'KSeF odmówił dostępu: certyfikat nie ma uprawnienia do wystawiania faktur (InvoiceWrite) w imieniu tej firmy. Firma musi je nadać w KSeF.'
  }
  if (status === 429) return 'KSeF: za dużo zapytań, spróbuj za minutę'
  const ex = (
    data?.exception as {
      exceptionDetailList?: { exceptionCode?: number; exceptionDescription?: string; details?: string[] }[]
    }
  )?.exceptionDetailList
  if (ex?.length) {
    return ex
      .map(d => [d.exceptionCode, d.exceptionDescription, ...(d.details ?? [])].filter(Boolean).join(': '))
      .join('; ')
  }
  if (data?.title || data?.detail) return [data.title, data.detail].filter(Boolean).join(': ')
  return err.message || 'Nieznany błąd KSeF'
}

interface MfKey {
  certificate: string
  publicKeyId?: string
  validFrom: string
  validTo: string
  usage: string[]
}

let keyCache: { key: MfKey; at: number } | null = null

export async function getMfKey(): Promise<MfKey> {
  if (keyCache && Date.now() - keyCache.at < 6 * 3600 * 1000) return keyCache.key
  const { data } = await ksefHttp.get<MfKey[]>(`${KSEF_BASE}/security/public-key-certificates`)
  const now = Date.now()
  const key = data
    .filter(k => k.usage?.includes('SymmetricKeyEncryption'))
    .filter(k => new Date(k.validFrom).getTime() <= now && now < new Date(k.validTo).getTime())
    .sort((a, b) => new Date(b.validFrom).getTime() - new Date(a.validFrom).getTime())[0]
  if (!key) throw new Error('KSeF nie udostępnił klucza publicznego do szyfrowania')
  keyCache = { key, at: now }
  return key
}

function derToPem(b64: string): string {
  return `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END CERTIFICATE-----\n`
}

export function encryptionData(certB64: string) {
  const key = crypto.randomBytes(32)
  const iv = crypto.randomBytes(16)
  const pub = new crypto.X509Certificate(derToPem(certB64)).publicKey
  const encryptedKey = crypto.publicEncrypt(
    { key: pub, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
    key,
  )
  return { key, iv, encryptedKey: encryptedKey.toString('base64'), ivB64: iv.toString('base64') }
}

export function encryptInvoice(xml: string, key: Buffer, iv: Buffer) {
  const plain = Buffer.from(xml, 'utf8')
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv)
  const enc = Buffer.concat([cipher.update(plain), cipher.final()])
  const sha = (b: Buffer) => crypto.createHash('sha256').update(b).digest('base64')
  return {
    invoiceHash: sha(plain),
    invoiceSize: plain.length,
    encryptedInvoiceHash: sha(enc),
    encryptedInvoiceSize: enc.length,
    encryptedInvoiceContent: enc.toString('base64'),
  }
}

/** Link do weryfikacji faktury (KOD I) – NIP sprzedawcy, data P_1 (DD-MM-RRRR), SHA-256 XML w Base64URL. */
export function ksefVerificationUrl(sellerNip: string, issueDate: string, hashB64: string): string {
  const [y, m, d] = issueDate.slice(0, 10).split('-')
  const b64url = hashB64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${KSEF_QR_BASE}/invoice/${sellerNip}/${d}-${m}-${y}/${b64url}`
}

async function companyToken(supabase: Supa, companyId: string): Promise<{ token: string; nip: string }> {
  const { data: company } = await readChecked(
    supabase.from('companies').select('id, nip').eq('id', companyId).maybeSingle(),
  )
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) throw new Error('Firma nie ma poprawnego NIP-u')
  const { data: integration } = await readChecked(
    supabase.from('ksef_integrations').select('*').eq('company_id', companyId).maybeSingle(),
  )
  const token = await getToken(supabase, companyId, nip, (integration ?? {}) as Record<string, string | null>)
  return { token, nip }
}

/** Czerwony komunikat, gdy firma nie ma czym wysyłać faktur (tekst też w lib/ksef/access-summary.ts) */
export const NO_SEND_INTEGRATION_MESSAGE =
  'Brak integracji z KSeF na wysyłanie faktur. Wklej token KSeF firmy z uprawnieniem do wystawiania faktur (Integracje → KSeF → „Wklej token KSeF”) albo poproś księgową, żeby wysłała fakturę.'

/** Osoba, która wysyła, nie ma własnego tokena z prawem wystawiania (wysyłka zawsze tylko własnym tokenem) */
export const OWN_TOKEN_REQUIRED_MESSAGE =
  'Brak Twojej integracji z KSeF na wysyłanie faktur. Faktury do KSeF wysyła się tylko własnym upoważnieniem: dodaj swój token w Integracje → KSeF → „Mój token KSeF” (Profil Zaufany albo wklejony token z uprawnieniem do wystawiania faktur). Właściciel musi wcześniej nadać Ci w KSeF uprawnienie do wystawiania faktur.'

/**
 * Logowanie do WYSYŁKI (lib/ksef/credentials.ts → sendCredentials): tylko własny dostęp osoby, która wysyła
 * (jej token, token firmy dodany przez nią, certyfikat księgowej gdy wysyła ona sama). Zawsze świeże logowanie –
 * KSeF przy każdej wysyłce podaje aktualne uprawnienia; poświadczenie bez prawa wystawiania jest pomijane.
 */
async function sendToken(companyId: string, actorUserId?: string | null): Promise<{ token: string; nip: string }> {
  const supabase = createServiceRoleClient()
  const { data: company } = await readChecked(
    supabase.from('companies').select('id, nip').eq('id', companyId).maybeSingle(),
  )
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  if (nip.length !== 10) throw new Error('Firma nie ma poprawnego NIP-u')
  const missing = OWN_TOKEN_REQUIRED_MESSAGE
  const creds = (await sendCredentials(companyId, actorUserId, supabase)).map(fromStored)
  if (!creds.length) throw new Error(missing)
  const client = createKsefClient({
    companyId,
    nip,
    environment: ksefEnvironment(),
    authMethod: 'certificate',
    canReceiveInvoices: true,
    canSendInvoices: true,
  })
  let lastError: unknown = null
  for (const c of creds) {
    try {
      const r = await client.authenticateWith(nip, [c])
      if (r.canSendInvoices) return { token: r.accessToken, nip }
    } catch (e) {
      lastError = e
      const err = e as { noPermissions?: boolean; statusCode?: number; certInvalid?: boolean }
      if (!(err?.noPermissions || err?.statusCode === 415 || err?.certInvalid || c.storedId)) throw e
    }
  }
  const err = lastError as { noPermissions?: boolean; statusCode?: number } | null
  if (!lastError || err?.noPermissions || err?.statusCode === 415) throw new Error(missing)
  throw lastError
}

interface InvoiceStatus {
  ksefNumber?: string
  acquisitionDate?: string
  status: { code: number; description: string; details?: string[] }
}

function classify(st: InvoiceStatus): 'accepted' | 'processing' | 'rejected' {
  if (st.status.code === 200) return 'accepted'
  if (st.status.code < 200) return 'processing'
  return 'rejected'
}

async function applyStatus(supabase: Supa, invoiceId: string, st: InvoiceStatus) {
  const kind = classify(st)
  const upd: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (kind === 'accepted') {
    upd.ksef_status = 'accepted'
    upd.ksef_number = st.ksefNumber ?? null
    upd.ksef_accepted_at = st.acquisitionDate ?? new Date().toISOString()
    upd.ksef_error = null
  } else if (kind === 'processing') {
    upd.ksef_status = 'processing'
  } else {
    upd.ksef_status = 'rejected'
    upd.ksef_error = [`${st.status.code} ${st.status.description}`, ...(st.status.details ?? [])].join('\n')
  }
  if (kind === 'rejected' && st.status.code === 440) {
    // Duplikat po ponownej wysyłce: pierwsza wysyłka mogła zostać przyjęta. Szukamy jej wśród faktur
    // pobranych z KSeF, zanim pokażemy przyjętą fakturę jako odrzuconą (audyt architektury 20.12.2026 A-06).
    const { data: inv } = await readChecked(
      supabase.from('sales_invoices').select('id, company_id, number').eq('id', invoiceId).maybeSingle(),
    )
    const hit = inv ? await findInImportedSales(supabase, inv) : null
    if (hit) {
      await supabase
        .from('sales_invoices')
        .update({
          ksef_status: 'accepted',
          ksef_number: hit.ksef_number,
          ksef_accepted_at: hit.acquisition_date ?? new Date().toISOString(),
          ksef_error: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', invoiceId)
      return 'accepted' as const
    }
    // Nie ma jej jeszcze wśród pobranych: nie odblokowujemy faktury do zmian (jak przy „odrzuconej”) – zostaje
    // „w trakcie wysyłki” bez numeru referencyjnego, a „Sprawdź status” odnajdzie ją po pobraniu faktur (audyt S1-N02)
    await supabase
      .from('sales_invoices')
      .update({
        ksef_status: 'sending',
        ksef_invoice_ref: null,
        ksef_error: DUPLICATE_MESSAGE,
        updated_at: new Date().toISOString(),
      })
      .eq('id', invoiceId)
    return 'processing' as const
  }
  await supabase.from('sales_invoices').update(upd).eq('id', invoiceId)
  return kind
}

/** Faktura sprzedaży o tym numerze wśród faktur pobranych z KSeF (ten sam NIP sprzedawcy). */
async function findInImportedSales(
  supabase: Supa,
  inv: Record<string, unknown>,
): Promise<{ ksef_number: string; acquisition_date: string | null } | null> {
  const { data: company } = await readChecked(
    supabase.from('companies').select('nip').eq('id', inv.company_id).maybeSingle(),
  )
  const nip = String(company?.nip ?? '').replace(/\D/g, '')
  if (!nip || !inv.number) return null
  const { data: found } = await readChecked(
    supabase
      .from('ksef_imported_invoices')
      .select('ksef_number, acquisition_date, seller_nip')
      .eq('company_id', String(inv.company_id))
      .eq('invoice_number', String(inv.number))
      .limit(5),
  )
  const hit = (
    (found ?? []) as { ksef_number: string | null; acquisition_date: string | null; seller_nip: string | null }[]
  ).find(f => String(f.seller_nip ?? '').replace(/\D/g, '') === nip)
  return hit?.ksef_number ? { ksef_number: hit.ksef_number, acquisition_date: hit.acquisition_date } : null
}

/**
 * Wysyła faktury jednej firmy w jednej sesji interaktywnej.
 * Faktury muszą być wystawione i jeszcze nie przyjęte przez KSeF.
 */
/**
 * opts.actorUserId: kto wysyła – faktura idzie tylko jego własnym dostępem do KSeF. Wysyłki automatyczne
 * podają osobę: faktury cykliczne – autora harmonogramu, po akceptacji – osobę akceptującą.
 */
export async function sendInvoicesToKsef(
  companyId: string,
  invoiceIds: string[],
  opts: { actorUserId?: string | null } = {},
): Promise<SendResult[]> {
  if (isRecoveryMode()) {
    return invoiceIds.map(id => ({ id, number: null, status: 'error' as const, message: RECOVERY_BLOCKED_MESSAGE }))
  }
  // Firma demo nigdy nie łączy się z KSeF (lib/demo/guard.ts)
  if ((await isDemoCompany(companyId)) || (await isDemoRequest())) {
    return invoiceIds.map(id => ({ id, number: null, status: 'error' as const, message: DEMO_BLOCKED_MESSAGE }))
  }
  const supabase = createServiceRoleClient()
  const { data: rows } = await readChecked(
    supabase
      .from('sales_invoices')
      .select('id, company_id, number, status, ksef_status, kind, oss_country')
      .in('id', invoiceIds)
      .eq('company_id', companyId),
  )
  const results: SendResult[] = []
  let todo: { id: string; number: string | null; xml: string; hash: string }[] = []

  for (const r of rows ?? []) {
    if (r.kind === 'PRO') {
      results.push({
        id: r.id,
        number: r.number,
        status: 'error',
        message: 'Proforma nie jest fakturą VAT i nie trafia do KSeF',
      })
      continue
    }
    if (r.oss_country) {
      results.push({
        id: r.id,
        number: r.number,
        status: 'error',
        message: 'Faktura w procedurze OSS jest wyłączona z KSeF — przekaż ją nabywcy (PDF, e-mail)',
      })
      continue
    }
    if (r.status !== 'issued') {
      results.push({ id: r.id, number: r.number, status: 'error', message: 'Faktura nie jest wystawiona' })
      continue
    }
    if (['accepted', 'processing', 'sending'].includes(r.ksef_status)) {
      results.push({ id: r.id, number: r.number, status: 'error', message: 'Faktura jest już w KSeF albo w trakcie' })
      continue
    }
    // Ścieżka akceptacji sprzedaży: bez akceptacji faktura nie idzie do KSeF (pierwsza próba wysyła ją do akceptacji)
    const gate = await saleKsefGate(companyId, r.id)
    if (gate) {
      results.push({ id: r.id, number: r.number, status: 'error', message: gate })
      continue
    }
    const x = await getInvoiceXml(r.id, { persist: true })
    if ('errors' in x) {
      await supabase
        .from('sales_invoices')
        .update({ ksef_status: 'error', ksef_error: x.errors.join('\n') })
        .eq('id', r.id)
      results.push({ id: r.id, number: r.number, status: 'error', message: x.errors.join('; ') })
      continue
    }
    todo.push({ id: r.id, number: r.number, xml: x.xml, hash: x.hash })
  }
  if (!todo.length) return results

  // Oznacz jako wysyłane (blokuje edycję na czas wysyłki). Warunkowo: faktura, którą w międzyczasie
  // zajęło inne wywołanie (podwójne kliknięcie, dwie karty), nie zostanie wysłana drugi raz.
  const { data: claimed, error: claimError } = await supabase
    .from('sales_invoices')
    // Czas zajęcia (ksef_sent_at) chroni trwającą wysyłkę przed „Sprawdź status” i cronem (A-06); stare
    // numery sesji z poprzedniej, odrzuconej wysyłki są czyszczone, żeby nikt nie sprawdzał starej sesji.
    .update({
      ksef_status: 'sending',
      ksef_error: null,
      ksef_sent_at: new Date().toISOString(),
      ksef_session_ref: null,
      ksef_invoice_ref: null,
    })
    .in(
      'id',
      todo.map(t => t.id),
    )
    // Anulowana w międzyczasie faktura nie idzie do KSeF
    .eq('status', 'issued')
    .or('ksef_status.is.null,ksef_status.not.in.(accepted,processing,sending)')
    .select('id')
  // Bez zajęcia nie wysyłamy: równoległe wywołanie mogłoby wysłać te same faktury drugi raz (audyt nocny 17.12, B-08)
  if (claimError) {
    console.warn('[ksef-send] nie zajęto faktur do wysyłki:', claimError.message)
    for (const t of todo) {
      results.push({
        id: t.id,
        number: t.number,
        status: 'error',
        message: 'Nie udało się rozpocząć wysyłki – spróbuj ponownie',
      })
    }
    return results
  }
  {
    const ok = new Set((claimed ?? []).map((c: { id: string }) => c.id))
    for (const t of todo.filter(t => !ok.has(t.id))) {
      results.push({ id: t.id, number: t.number, status: 'error', message: 'Faktura jest już w KSeF albo w trakcie' })
    }
    todo = todo.filter(t => ok.has(t.id))
    if (!todo.length) return results
  }

  let token: string
  let sessionRef: string
  let enc: ReturnType<typeof encryptionData>
  try {
    // Wysyłka automatyczna (faktury cykliczne): w imieniu osoby, która utworzyła fakturę
    let actor = opts.actorUserId ?? null
    if (!actor) {
      const { data: inv } = await readChecked(
        supabase
          .from('sales_invoices')
          .select('created_by')
          .in(
            'id',
            todo.map(t => t.id),
          )
          .limit(1)
          .maybeSingle(),
      )
      actor = inv?.created_by ? String(inv.created_by) : null
    }
    const auth = await sendToken(companyId, actor)
    token = auth.token
    const mf = await getMfKey()
    enc = encryptionData(mf.certificate)
    const { data } = await ksefHttp.post(
      `${KSEF_BASE}/sessions/online`,
      {
        formCode: { systemCode: FA3_SYSTEM_CODE, schemaVersion: FA3_SCHEMA_VERSION, value: 'FA' },
        encryption: { encryptedSymmetricKey: enc.encryptedKey, initializationVector: enc.ivB64 },
      },
      { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } },
    )
    sessionRef = data.referenceNumber
  } catch (e) {
    const msg = e instanceof Error && !(e as AxiosError).isAxiosError ? e.message : ksefErrorMessage(e)
    await supabase
      .from('sales_invoices')
      .update({ ksef_status: 'error', ksef_error: msg, ksef_sent_at: null })
      .in(
        'id',
        todo.map(t => t.id),
      )
    return [...results, ...todo.map(t => ({ id: t.id, number: t.number, status: 'error' as const, message: msg }))]
  }

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
  const sent: { id: string; number: string | null; invRef: string }[] = []
  for (const t of todo) {
    // Zamiar wysyłki zapisany PRZED przekazaniem faktury: gdy zapis wyniku się nie uda (awaria bazy),
    // „Sprawdź status” wie, że faktura mogła już trafić do KSeF, i nie podpowiada ponownej wysyłki.
    const { error: intentError } = await supabase
      .from('sales_invoices')
      .update({ ksef_session_ref: sessionRef, ksef_invoice_ref: null, ksef_sent_at: new Date().toISOString() })
      .eq('id', t.id)
    if (intentError) {
      const message = 'Nie udało się zapisać rozpoczęcia wysyłki – faktura nie została wysłana, spróbuj ponownie'
      await supabase.from('sales_invoices').update({ ksef_status: 'error', ksef_error: message }).eq('id', t.id)
      results.push({ id: t.id, number: t.number, status: 'error', message })
      continue
    }
    let posted = false
    let requestStarted = false
    try {
      const body = encryptInvoice(t.xml, enc.key, enc.iv)
      requestStarted = true
      const { data } = await ksefHttp.post(`${KSEF_BASE}/sessions/online/${sessionRef}/invoices`, body, { headers })
      posted = true
      const saved = await retryWrite(() =>
        supabase
          .from('sales_invoices')
          .update({
            ksef_status: 'processing',
            ksef_session_ref: sessionRef,
            ksef_invoice_ref: data.referenceNumber,
            ksef_sent_at: new Date().toISOString(),
          })
          .eq('id', t.id),
      )
      if (!saved) {
        // KSeF ma fakturę, baza nie ma numeru referencyjnego: zostaje „w trakcie”, bez ponownej wysyłki
        results.push({ id: t.id, number: t.number, status: 'processing', message: UNKNOWN_RESULT_MESSAGE })
        continue
      }
      sent.push({ id: t.id, number: t.number, invRef: data.referenceNumber })
    } catch (e) {
      if (posted) {
        results.push({ id: t.id, number: t.number, status: 'processing', message: UNKNOWN_RESULT_MESSAGE })
        continue
      }
      // Brak odpowiedzi HTTP (limit czasu, zerwane połączenie): KSeF mógł fakturę przyjąć. Zostaje „w trakcie
      // wysyłki” z zapisaną sesją, a „Sprawdź status” uzgodni wynik z KSeF – bez ponownej wysyłki (audyt B-08).
      // Status „error” (z możliwością ponownej wysyłki) tylko przy prawdziwej odpowiedzi 4xx/5xx albo błędzie przed wysłaniem.
      if (requestStarted && isUnknownSendOutcome(e)) {
        console.warn('[ksef-send] brak odpowiedzi KSeF po wysłaniu faktury – wynik do sprawdzenia:', t.id)
        results.push({ id: t.id, number: t.number, status: 'processing', message: NO_RESPONSE_MESSAGE })
        continue
      }
      const msg = ksefErrorMessage(e)
      await supabase.from('sales_invoices').update({ ksef_status: 'error', ksef_error: msg }).eq('id', t.id)
      results.push({ id: t.id, number: t.number, status: 'error', message: msg })
    }
  }

  try {
    await ksefHttp.post(`${KSEF_BASE}/sessions/online/${sessionRef}/close`, {}, { headers })
  } catch {
    // Sesja zamknie się sama po 12 h; statusy faktur da się sprawdzić i tak.
  }

  // Krótko czekamy na weryfikację (zwykle kilka sekund)
  const pending = new Map(sent.map(s => [s.id, s]))
  const deadline = Date.now() + 20000
  while (pending.size && Date.now() < deadline) {
    await sleep(2500)
    for (const s of [...pending.values()]) {
      try {
        const { data } = await ksefHttp.get<InvoiceStatus>(`${KSEF_BASE}/sessions/${sessionRef}/invoices/${s.invRef}`, {
          headers,
        })
        const kind = await applyStatus(supabase, s.id, data)
        if (data.status.code === 440 && kind === 'processing') {
          pending.delete(s.id)
          results.push({ id: s.id, number: s.number, status: 'processing', message: DUPLICATE_MESSAGE })
        } else if (kind !== 'processing') {
          pending.delete(s.id)
          results.push({
            id: s.id,
            number: s.number,
            status: kind,
            ksef_number: data.ksefNumber ?? null,
            message: kind === 'rejected' ? `${data.status.code} ${data.status.description}` : undefined,
          })
        }
      } catch {
        /* spróbujemy w kolejnej rundzie */
      }
    }
  }
  for (const s of pending.values()) {
    results.push({ id: s.id, number: s.number, status: 'processing', message: 'KSeF jeszcze przetwarza fakturę' })
  }
  return results
}

/** Błąd klienta HTTP bez odpowiedzi serwera (limit czasu, zerwane połączenie, DNS) – wynik wysyłki nieznany. */
function isNoResponseError(e: unknown): boolean {
  const ax = e as AxiosError | null
  return !!ax && ax.isAxiosError === true && !ax.response
}

/**
 * Wynik wysłania faktury nieznany: brak odpowiedzi albo błąd serwera KSeF (5xx – bramka mogła przyjąć fakturę
 * przed awarią). Faktura zostaje „w trakcie” z zapisaną sesją, bez odblokowania do zmian (audyt S1-N02).
 */
export function isUnknownSendOutcome(e: unknown): boolean {
  if (isNoResponseError(e)) return true
  const ax = e as AxiosError | null
  return !!ax && ax.isAxiosError === true && (ax.response?.status ?? 0) >= 500
}

/** Komunikat, gdy KSeF mógł przyjąć fakturę, a wynik nie zapisał się w bazie. */
export const UNKNOWN_RESULT_MESSAGE =
  'Faktura mogła trafić do KSeF, ale nie udało się zapisać wyniku. Nie wysyłaj jej ponownie – użyj „Sprawdź status” za kilka minut.'

/** KSeF odrzucił fakturę jako duplikat (440): faktura o tym numerze już tam jest. */
export const DUPLICATE_MESSAGE =
  'Duplikat: faktura o tym numerze jest już w KSeF – nie wystawiaj jej ponownie. „Sprawdź status” połączy ją z numerem KSeF po pobraniu faktur.'

/** Komunikat, gdy KSeF nie odpowiedział na wysłanie faktury (limit czasu, zerwane połączenie). */
export const NO_RESPONSE_MESSAGE =
  'KSeF nie odpowiedział na czas – faktura mogła do niego trafić. Nie wysyłaj jej ponownie – użyj „Sprawdź status” za kilka minut.'

/** Sesja interaktywna KSeF zamyka się najpóźniej po 12 h; po tym czasie wynik nieznanej wysyłki już się nie zmieni. */
export const KSEF_SESSION_MAX_MS = 12 * 60 * 60 * 1000
/** Zajęcie faktury do wysyłki młodsze niż tyle uznajemy za trwającą wysyłkę. */
export const KSEF_SEND_STALE_MS = 10 * 60 * 1000

async function retryWrite(op: () => PromiseLike<{ error: unknown }>, tries = 3): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const { error } = await op()
    if (!error) return true
    if (i < tries - 1) await sleep(500 * (i + 1))
  }
  return false
}

/**
 * Faktura „w trakcie wysyłki” z zapisaną sesją, bez numeru referencyjnego: szukamy jej w fakturach sprzedaży
 * pobranych z KSeF (ten sam numer i NIP sprzedawcy). Znaleziona → przyjęta z numerem KSeF. Nieznaleziona →
 * zostaje zablokowana do wygaśnięcia sesji; potem można wysłać ponownie (KSeF i tak odrzuca duplikat kodem 440).
 */
async function reconcileUnknownSend(
  supabase: Supa,
  inv: Record<string, unknown>,
): Promise<{ status: string; message?: string }> {
  {
    const hit = await findInImportedSales(supabase, inv)
    if (hit) {
      await supabase
        .from('sales_invoices')
        .update({
          ksef_status: 'accepted',
          ksef_number: hit.ksef_number,
          ksef_accepted_at: hit.acquisition_date ?? new Date().toISOString(),
          ksef_error: null,
        })
        .eq('id', String(inv.id))
      return { status: 'accepted', message: `Faktura jest w KSeF (numer ${hit.ksef_number})` }
    }
  }
  const started = Date.parse(String(inv.ksef_sent_at ?? inv.updated_at ?? ''))
  if (Number.isFinite(started) && Date.now() - started > KSEF_SESSION_MAX_MS) {
    const message =
      'Nie znaleziono faktury w KSeF po zamknięciu sesji wysyłki. Przed ponowną wysyłką sprawdź ją w Aplikacji Podatnika KSeF – duplikat KSeF odrzuci kodem 440.'
    await supabase.from('sales_invoices').update({ ksef_status: 'error', ksef_error: message }).eq('id', String(inv.id))
    return { status: 'error', message }
  }
  return { status: 'sending', message: UNKNOWN_RESULT_MESSAGE }
}

/**
 * Sprawdza status faktury w KSeF i (dla przyjętej) pobiera UPO.
 */
export async function refreshKsefStatus(invoiceId: string): Promise<{ status: string; message?: string }> {
  const supabase = createServiceRoleClient()
  const { data: inv } = await readChecked(supabase.from('sales_invoices').select('*').eq('id', invoiceId).maybeSingle())
  if (!inv) return { status: 'error', message: 'Nie znaleziono faktury' }
  if (inv.ksef_status === 'sending' && inv.ksef_session_ref && !inv.ksef_invoice_ref) {
    // Wynik wysyłki nieznany: faktura mogła zostać przyjęta. Najpierw szukamy jej wśród faktur
    // sprzedaży pobranych z KSeF; ponowną wysyłkę odblokowujemy dopiero po wygaśnięciu sesji (12 h).
    return reconcileUnknownSend(supabase, inv)
  }
  if (!inv.ksef_session_ref || !inv.ksef_invoice_ref) {
    if (inv.ksef_status === 'sending') {
      // Świeże zajęcie: wysyłka właśnie loguje się do KSeF – nie zamieniamy jej w błąd (audyt A-06)
      const claimedAt = Date.parse(String(inv.ksef_sent_at ?? inv.updated_at ?? ''))
      if (Number.isFinite(claimedAt) && Date.now() - claimedAt < KSEF_SEND_STALE_MS)
        return { status: 'sending', message: 'Wysyłka do KSeF trwa – sprawdź status za kilka minut' }
      // Wysyłka przerwana przed przekazaniem faktury (np. limit czasu) – pozwól wysłać ponownie
      const message = 'Wysyłka została przerwana, wyślij fakturę ponownie'
      await supabase.from('sales_invoices').update({ ksef_status: 'error', ksef_error: message }).eq('id', invoiceId)
      return { status: 'error', message }
    }
    return { status: inv.ksef_status, message: 'Faktura nie była wysyłana' }
  }
  try {
    const { token } = await companyToken(supabase, inv.company_id)
    const headers = { Authorization: `Bearer ${token}` }
    let status = inv.ksef_status as string
    if (status !== 'accepted') {
      const { data } = await ksefHttp.get<InvoiceStatus>(
        `${KSEF_BASE}/sessions/${inv.ksef_session_ref}/invoices/${inv.ksef_invoice_ref}`,
        { headers },
      )
      status = await applyStatus(supabase, invoiceId, data)
    }
    if (status === 'accepted' && !inv.ksef_upo) {
      try {
        const { data: upo } = await ksefHttp.get<string>(
          `${KSEF_BASE}/sessions/${inv.ksef_session_ref}/invoices/${inv.ksef_invoice_ref}/upo`,
          { headers: { ...headers, Accept: 'application/xml' }, responseType: 'text' },
        )
        if (upo) await supabase.from('sales_invoices').update({ ksef_upo: upo }).eq('id', invoiceId)
      } catch {
        return { status, message: 'Faktura jest w KSeF, UPO będzie dostępne za chwilę' }
      }
    }
    return { status }
  } catch (e) {
    const msg = e instanceof Error && !(e as AxiosError).isAxiosError ? e.message : ksefErrorMessage(e)
    return { status: inv.ksef_status, message: msg }
  }
}
