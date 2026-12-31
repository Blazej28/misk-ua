import crypto from 'node:crypto'
import { MAX_UPLOAD_BYTES } from '@/lib/storage/upload-limits'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'

/**
 * WhatsApp Business Platform – Meta Cloud API.
 *
 * Zmienne środowiskowe:
 * - META_WA_PHONE_NUMBER_ID       – Phone Number ID numeru nadawcy
 * - META_WA_ACCESS_TOKEN          – stały token użytkownika systemu (tylko w Vercel)
 * - META_WA_APP_SECRET            – App Secret aplikacji, do sprawdzania podpisu webhooka
 * - META_WA_VERIFY_TOKEN          – tekst do weryfikacji adresu webhooka w panelu Meta
 * - META_WA_DISPLAY_NUMBER        – (opcjonalnie) nasz numer, np. +15551713451, do historii rozmów
 * - META_WA_BUSINESS_ACCOUNT_ID   – (opcjonalnie) WABA ID, do szablonów
 */

export const META_GRAPH_VERSION = process.env.META_WA_GRAPH_VERSION || 'v25.0'
const GRAPH = 'https://graph.facebook.com'

export function metaConfigured(): boolean {
  return !!(process.env.META_WA_PHONE_NUMBER_ID && process.env.META_WA_ACCESS_TOKEN)
}

/**
 * Maks. rozmiar pojedynczego załącznika. Meta przyjmuje dokumenty do 100 MB (zdjęcia 5 MB, wideo 16 MB),
 * my zapisujemy do 50 MB – tyle, ile „Dodaj dokument” w aplikacji (lib/storage/upload-limits.ts).
 */
export const MAX_MEDIA_BYTES = MAX_UPLOAD_BYTES

/** Nasz numer w formacie zapisu w bazie (whatsapp:+…). */
export function metaFromNumber(display?: string | null): string {
  const raw = display || process.env.META_WA_DISPLAY_NUMBER || ''
  const digits = raw.replace(/\D/g, '')
  if (digits) return `whatsapp:+${digits}`
  return `whatsapp:meta-${process.env.META_WA_PHONE_NUMBER_ID ?? 'unknown'}`
}

/** Numer odbiorcy dla Meta: same cyfry z kierunkowym kraju. */
export function toMetaRecipient(to: string): string {
  return to.replace(/^whatsapp:/, '').replace(/\D/g, '')
}

/** Numer od Meta („48600100200”) → format zapisu w bazie („whatsapp:+48600100200”). */
export function fromMetaWaId(waId: string): string {
  return `whatsapp:+${waId.replace(/\D/g, '')}`
}

/** Podpis X-Hub-Signature-256 = HMAC-SHA256 surowego body kluczem App Secret. Bez sekretu zawsze odrzuca. */
export function isValidMetaSignature(
  rawBody: string,
  header: string | null,
  secret = process.env.META_WA_APP_SECRET,
): boolean {
  if (!secret || !header || !header.startsWith('sha256=')) return false
  const expected = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')
  const got = header.slice('sha256='.length)
  if (got.length !== expected.length || !/^[0-9a-f]+$/i.test(got)) return false
  return crypto.timingSafeEqual(Buffer.from(got, 'hex'), Buffer.from(expected, 'hex'))
}

/** Odpowiedź na weryfikację adresu webhooka (GET z hub.mode=subscribe). */
export function verifyMetaChallenge(
  params: URLSearchParams,
  verifyToken = process.env.META_WA_VERIFY_TOKEN,
): string | null {
  if (!verifyToken) return null
  if (params.get('hub.mode') !== 'subscribe') return null
  const got = Buffer.from(params.get('hub.verify_token') ?? '')
  const want = Buffer.from(verifyToken)
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null
  return params.get('hub.challenge')
}

export interface MetaIncomingMessage {
  id: string
  from: string
  timestamp: string
  type: string
  text: string
  /** Załączniki (image, document, audio, video, sticker) – do pobrania przez Graph API */
  media: { id: string; mimeType: string; fileName: string | null }[]
  contactName: string | null
  phoneNumberId: string | null
  displayNumber: string | null
}

export interface MetaStatus {
  id: string
  status: string
  recipient: string
  errors: string | null
  /** Rozliczenie Meta (od 7.2025 per wiadomość): czy płatna i w jakiej kategorii – bez kwoty */
  pricing: { billable: boolean | null; category: string | null; type: string | null } | null
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Rozkłada webhook Meta na wiadomości przychodzące i statusy wysłanych. */
export function parseMetaWebhook(payload: unknown): { messages: MetaIncomingMessage[]; statuses: MetaStatus[] } {
  const messages: MetaIncomingMessage[] = []
  const statuses: MetaStatus[] = []
  const root = obj(payload)
  if (root.object !== 'whatsapp_business_account') return { messages, statuses }
  for (const entry of arr(root.entry)) {
    for (const change of arr(obj(entry).changes)) {
      const c = obj(change)
      if (c.field !== 'messages') continue
      const value = obj(c.value)
      const meta = obj(value.metadata)
      const names = new Map<string, string>()
      for (const ct of arr(value.contacts)) {
        const o = obj(ct)
        names.set(str(o.wa_id), str(obj(o.profile).name))
      }
      for (const m of arr(value.messages)) {
        const o = obj(m)
        const type = str(o.type)
        let text = ''
        const media: MetaIncomingMessage['media'] = []
        if (type === 'text') text = str(obj(o.text).body)
        else if (type === 'button') text = str(obj(o.button).text)
        else if (type === 'interactive') {
          const i = obj(o.interactive)
          text = str(obj(i.button_reply).title) || str(obj(i.list_reply).title)
        } else if (['image', 'document', 'audio', 'video', 'sticker'].includes(type)) {
          const md = obj(o[type])
          text = str(md.caption)
          if (str(md.id))
            media.push({
              id: str(md.id),
              mimeType: str(md.mime_type) || 'application/octet-stream',
              fileName: str(md.filename) || null,
            })
        }
        messages.push({
          id: str(o.id),
          from: str(o.from),
          timestamp: str(o.timestamp),
          type,
          text,
          media,
          contactName: names.get(str(o.from)) || null,
          phoneNumberId: str(meta.phone_number_id) || null,
          displayNumber: str(meta.display_phone_number) || null,
        })
      }
      for (const s of arr(value.statuses)) {
        const o = obj(s)
        const errs = arr(o.errors)
          .map(e => `${str(obj(e).code) || obj(e).code}: ${str(obj(e).title)}`)
          .join('; ')
        const pr = obj(o.pricing)
        const pricing = Object.keys(pr).length
          ? {
              billable: typeof pr.billable === 'boolean' ? pr.billable : null,
              category: str(pr.category) || null,
              type: str(pr.type) || null,
            }
          : null
        statuses.push({
          id: str(o.id),
          status: str(o.status),
          recipient: str(o.recipient_id),
          errors: errs || null,
          pricing,
        })
      }
    }
  }
  return { messages, statuses }
}

async function graph(path: string, init?: RequestInit & { json?: unknown }): Promise<Response> {
  const token = process.env.META_WA_ACCESS_TOKEN
  if (!token) throw new Error('Brak META_WA_ACCESS_TOKEN')
  const { json, ...rest } = init ?? {}
  return fetch(`${GRAPH}/${META_GRAPH_VERSION}/${path}`, {
    ...rest,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(rest.headers ?? {}),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    signal: rest.signal ?? AbortSignal.timeout(15000),
  })
}

async function postMessage(payload: Json): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (isRecoveryMode()) return { ok: false, error: RECOVERY_BLOCKED_MESSAGE }
  const phoneId = process.env.META_WA_PHONE_NUMBER_ID
  if (!phoneId) return { ok: false, error: 'Brak META_WA_PHONE_NUMBER_ID' }
  try {
    const res = await graph(`${phoneId}/messages`, {
      method: 'POST',
      json: { messaging_product: 'whatsapp', ...payload },
    })
    const data = obj(await res.json().catch(() => ({})))
    if (!res.ok) {
      const err = obj(data.error)
      return { ok: false, error: `Meta ${res.status}: ${str(err.message) || 'błąd wysyłki'}` }
    }
    const id = str(obj(arr(data.messages)[0]).id)
    return { ok: true, id }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Zwykły tekst – działa w 24 h od ostatniej wiadomości klienta. Limit Meta: 4096 znaków. */
export function metaSendText(to: string, body: string) {
  return postMessage({
    recipient_type: 'individual',
    to: toMetaRecipient(to),
    type: 'text',
    text: { preview_url: false, body: body.slice(0, 4096) },
  })
}

/** Dokument lub zdjęcie z publicznego adresu (np. faktura PDF). */
export function metaSendMedia(
  to: string,
  link: string,
  opts: { caption?: string; fileName?: string; image?: boolean } = {},
) {
  const type = opts.image ? 'image' : 'document'
  const media: Json = { link }
  if (opts.caption) media.caption = opts.caption.slice(0, 1024)
  if (!opts.image && opts.fileName) media.filename = opts.fileName
  return postMessage({ recipient_type: 'individual', to: toMetaRecipient(to), type, [type]: media })
}

/** Zatwierdzony szablon – jedyny sposób na pierwszą wiadomość poza oknem 24 h. */
export function metaSendTemplate(to: string, name: string, language: string, bodyParams: string[] = []) {
  const components = bodyParams.length
    ? [{ type: 'body', parameters: bodyParams.map(text => ({ type: 'text', text })) }]
    : undefined
  return postMessage({
    to: toMetaRecipient(to),
    type: 'template',
    template: { name, language: { code: language }, ...(components ? { components } : {}) },
  })
}

/**
 * Oznacza wiadomość jako przeczytaną (niebieskie ptaszki). Z `typing` pokazuje też „pisze…”
 * (znika po wysłaniu odpowiedzi albo po ok. 25 s). Gdy Meta odrzuci wskaźnik, zostaje samo przeczytanie.
 */
export async function metaMarkRead(messageId: string, opts: { typing?: boolean } = {}): Promise<boolean> {
  if (opts.typing) {
    const t = await postMessage({ status: 'read', message_id: messageId, typing_indicator: { type: 'text' } })
    if (t.ok) return true
  }
  const r = await postMessage({ status: 'read', message_id: messageId })
  return r.ok
}

/** Wynik pobrania załącznika z Meta: plik albo powód, dla którego go nie ma. */
export type MetaMediaResult =
  { buffer: ArrayBuffer; contentType: string } | { error: 'too_large' | 'download'; detail: string }

/**
 * Pobiera załącznik: media ID → krótkotrwały URL (ważny ok. 5 min) → bajty (z tokenem, tylko z hostów Meta).
 * Zwraca powód błędu, żeby użytkownik dostał właściwy komunikat (za duży / spróbuj ponownie), a log – szczegóły.
 */
export async function metaFetchMedia(mediaId: string, maxBytes: number): Promise<MetaMediaResult> {
  if (!/^\d+$/.test(mediaId)) return { error: 'download', detail: 'nieprawidłowe media ID' }
  const meta = await graph(mediaId)
  if (!meta.ok) return { error: 'download', detail: `Graph ${meta.status}` }
  const info = obj(await meta.json().catch(() => ({})))
  const url = str(info.url)
  if (!isAllowedMetaMediaUrl(url)) return { error: 'download', detail: 'adres pliku spoza Meta' }
  if (Number(info.file_size || 0) > maxBytes) return { error: 'too_large', detail: `file_size ${info.file_size}` }
  const token = process.env.META_WA_ACCESS_TOKEN as string
  // Pierwsza próba bywa przerwana (sieć, chwilowy błąd CDN) – jedna ponowna próba
  let res: Response | null = null
  for (let attempt = 0; attempt < 2; attempt++) {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45000) }).catch(
      () => null,
    )
    if (res?.ok) break
  }
  if (!res?.ok) return { error: 'download', detail: `pobieranie ${res?.status ?? 'sieć'}` }
  if (Number(res.headers.get('content-length') || 0) > maxBytes) return { error: 'too_large', detail: 'content-length' }
  const buffer = await res.arrayBuffer()
  if (buffer.byteLength > maxBytes) return { error: 'too_large', detail: `${buffer.byteLength} B` }
  return { buffer, contentType: str(info.mime_type) || res.headers.get('content-type') || 'application/octet-stream' }
}

/** Jak metaFetchMedia, ale null zamiast powodu błędu (np. wiadomości głosowe). */
export async function metaDownloadMedia(
  mediaId: string,
  maxBytes: number,
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  const r = await metaFetchMedia(mediaId, maxBytes)
  if ('error' in r) {
    console.warn('[whatsapp/meta] załącznik', mediaId, r.error, r.detail)
    return null
  }
  return r
}

/** Token wysyłamy tylko do serwerów Meta (lookaside.fbsbx.com / *.facebook.com / *.whatsapp.net). */
export function isAllowedMetaMediaUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    const h = u.hostname.toLowerCase()
    return (
      h === 'lookaside.fbsbx.com' ||
      h.endsWith('.fbsbx.com') ||
      h.endsWith('.facebook.com') ||
      h.endsWith('.whatsapp.net')
    )
  } catch {
    return false
  }
}

/**
 * Subskrypcja aplikacji na konto WhatsApp Business (WABA). Bez niej Meta nie wysyła
 * webhooków z wiadomościami przychodzącymi ani statusami doręczenia.
 */
export async function metaWabaSubscription(
  method: 'GET' | 'POST',
  wabaId = process.env.META_WA_BUSINESS_ACCOUNT_ID,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (!wabaId || !/^\d+$/.test(wabaId))
    return { ok: false, status: 400, data: { error: 'Brak poprawnego META_WA_BUSINESS_ACCOUNT_ID' } }
  const res = await graph(`${wabaId}/subscribed_apps`, { method })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

export interface MetaTemplateInfo {
  name: string
  status: string
  category: string
  language: string
  rejected_reason?: string
}

/** Szablony konta WhatsApp Business (nazwa, status zatwierdzenia, kategoria). */
export async function metaListTemplates(
  wabaId = process.env.META_WA_BUSINESS_ACCOUNT_ID,
): Promise<{ ok: true; templates: MetaTemplateInfo[] } | { ok: false; error: string }> {
  if (!wabaId || !/^\d+$/.test(wabaId)) return { ok: false, error: 'Brak poprawnego META_WA_BUSINESS_ACCOUNT_ID' }
  const res = await graph(`${wabaId}/message_templates?fields=name,status,category,language,rejected_reason&limit=200`)
  const data = obj(await res.json().catch(() => ({})))
  if (!res.ok) return { ok: false, error: `Meta ${res.status}: ${str(obj(data.error).message) || 'błąd'}` }
  return { ok: true, templates: arr(data.data).map(t => obj(t) as unknown as MetaTemplateInfo) }
}

/** Zgłasza szablon do zatwierdzenia przez Meta. */
export async function metaCreateTemplate(
  payload: Json,
  wabaId = process.env.META_WA_BUSINESS_ACCOUNT_ID,
): Promise<{ ok: boolean; status: number; data: unknown }> {
  if (!wabaId || !/^\d+$/.test(wabaId))
    return { ok: false, status: 400, data: { error: 'Brak poprawnego META_WA_BUSINESS_ACCOUNT_ID' } }
  const res = await graph(`${wabaId}/message_templates`, { method: 'POST', json: payload })
  const data = await res.json().catch(() => ({}))
  return { ok: res.ok, status: res.status, data }
}

export interface MetaPhoneHealth {
  ok: boolean
  displayNumber?: string
  verifiedName?: string
  qualityRating?: string
  error?: string
}

let phoneHealthCache: { at: number; value: MetaPhoneHealth } | null = null

/**
 * Sprawdza w Meta, czy numer nadawcy działa (token ważny, numer istnieje).
 * Wynik jest trzymany 5 minut, żeby strona Integracje nie odpytywała Meta przy każdym wejściu.
 */
export async function metaPhoneHealth(force = false): Promise<MetaPhoneHealth> {
  if (!metaConfigured()) return { ok: false, error: 'Brak konfiguracji Meta (numer lub token)' }
  if (!force && phoneHealthCache && Date.now() - phoneHealthCache.at < 5 * 60_000) return phoneHealthCache.value
  let value: MetaPhoneHealth
  try {
    const res = await graph(
      `${process.env.META_WA_PHONE_NUMBER_ID}?fields=display_phone_number,verified_name,quality_rating`,
      { signal: AbortSignal.timeout(8000) },
    )
    const data = obj(await res.json().catch(() => ({})))
    value = res.ok
      ? {
          ok: true,
          displayNumber: str(data.display_phone_number) || undefined,
          verifiedName: str(data.verified_name) || undefined,
          qualityRating: str(data.quality_rating) || undefined,
        }
      : { ok: false, error: `Meta ${res.status}: ${str(obj(data.error).message) || 'błąd'}` }
  } catch (e) {
    value = { ok: false, error: (e as Error).message }
  }
  phoneHealthCache = { at: Date.now(), value }
  return value
}
