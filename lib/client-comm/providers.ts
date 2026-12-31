import { CC_COUNTRY } from './country'
import { phoneDigits } from './core'
import { smsapiDeliver } from '@/lib/comm/sms'
import { isRecoveryMode, RECOVERY_BLOCKED_MESSAGE } from '@/lib/kopie/tryb-odtworzenia'

/**
 * Dostawcy wysyłki dla komunikacji FIRMY z jej klientami. Celowo osobno od lib/whatsapp/meta.ts (numer MiSKi):
 * tu każda funkcja dostaje dane nadawcy firmy jawnie (identyfikator numeru + token), nic nie bierze z env MiSKi.
 */

export type SendResult = { ok: true; id: string } | { ok: false; error: string }

const GRAPH = 'https://graph.facebook.com'
const graphVersion = () => process.env.META_WA_GRAPH_VERSION || 'v25.0'

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

async function graph(
  path: string,
  token: string,
  init: { method?: string; json?: unknown } = {},
): Promise<{ ok: boolean; status: number; data: Json }> {
  const res = await fetch(`${GRAPH}/${graphVersion()}/${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
    signal: AbortSignal.timeout(15_000),
  })
  const data = obj(await res.json().catch(() => ({})))
  return { ok: res.ok, status: res.status, data }
}

// ── Meta Cloud API (numer firmy albo numer od MiSK) ─────────────────────────

export interface MetaSender {
  phoneNumberId: string
  token: string
}

async function metaPost(s: MetaSender, payload: Json): Promise<SendResult> {
  if (isRecoveryMode()) return { ok: false, error: RECOVERY_BLOCKED_MESSAGE }
  try {
    const r = await graph(`${encodeURIComponent(s.phoneNumberId)}/messages`, s.token, {
      method: 'POST',
      json: { messaging_product: 'whatsapp', ...payload },
    })
    if (!r.ok) return { ok: false, error: `Meta ${r.status}: ${str(obj(r.data.error).message) || 'error'}` }
    const id = str(obj((r.data.messages as unknown[] | undefined)?.[0]).id)
    return { ok: true, id }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

export function metaText(s: MetaSender, to: string, body: string) {
  return metaPost(s, {
    recipient_type: 'individual',
    to: phoneDigits(to),
    type: 'text',
    text: { preview_url: true, body: body.slice(0, 4096) },
  })
}

export function metaMedia(
  s: MetaSender,
  to: string,
  link: string,
  o: { image?: boolean; caption?: string; fileName?: string },
) {
  const type = o.image ? 'image' : 'document'
  const media: Json = { link }
  if (o.caption) media.caption = o.caption.slice(0, 1024)
  if (!o.image && o.fileName) media.filename = o.fileName
  return metaPost(s, { recipient_type: 'individual', to: phoneDigits(to), type, [type]: media })
}

export function metaTemplate(
  s: MetaSender,
  to: string,
  name: string,
  params: string[],
  language: string = CC_COUNTRY.waTemplateLang,
) {
  const components = params.length
    ? [{ type: 'body', parameters: params.map(text => ({ type: 'text', text: text.slice(0, 1000) || '-' })) }]
    : undefined
  return metaPost(s, {
    to: phoneDigits(to),
    type: 'template',
    template: { name, language: { code: language }, ...(components ? { components } : {}) },
  })
}

/** Sprawdzenie numeru firmy: czy token pasuje do identyfikatora i jaki to numer. */
export async function metaPhoneInfo(
  phoneNumberId: string,
  token: string,
): Promise<{ ok: true; display: string; name: string | null; quality: string | null } | { ok: false; error: string }> {
  try {
    const r = await graph(
      `${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name,quality_rating`,
      token,
    )
    if (!r.ok) return { ok: false, error: `Meta ${r.status}: ${str(obj(r.data.error).message) || 'error'}` }
    return {
      ok: true,
      display: str(r.data.display_phone_number),
      name: str(r.data.verified_name) || null,
      quality: str(r.data.quality_rating) || null,
    }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Podpina aplikację (właściciela tokenu) pod webhooki konta WhatsApp Business firmy – bez tego nie dostaniemy odpowiedzi klientów. */
export async function metaSubscribeApp(wabaId: string, token: string): Promise<boolean> {
  try {
    const r = await graph(`${encodeURIComponent(wabaId)}/subscribed_apps`, token, { method: 'POST' })
    return r.ok
  } catch {
    return false
  }
}

/** Embedded Signup: wymiana jednorazowego kodu na token firmy (aplikacja MiSK jako Tech Provider). */
export async function metaExchangeCode(
  code: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID
  const secret = process.env.META_WA_APP_SECRET
  if (!appId || !secret) return { ok: false, error: 'not_configured' }
  try {
    const u = new URL(`${GRAPH}/${graphVersion()}/oauth/access_token`)
    u.searchParams.set('client_id', appId)
    u.searchParams.set('client_secret', secret)
    u.searchParams.set('code', code)
    const res = await fetch(u, { signal: AbortSignal.timeout(15_000) })
    const data = obj(await res.json().catch(() => ({})))
    if (!res.ok || !str(data.access_token))
      return { ok: false, error: str(obj(data.error).message) || `Meta ${res.status}` }
    return { ok: true, token: str(data.access_token) }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

/** Rejestracja numeru w Cloud API (po Embedded Signup, poza trybem współistnienia z aplikacją WhatsApp Business). */
export async function metaRegisterNumber(phoneNumberId: string, token: string, pin: string): Promise<boolean> {
  return (await metaRegisterNumberDetailed(phoneNumberId, token, pin)).ok
}

/** Rejestracja numeru w Cloud API z komunikatem błędu Meta (ręczne podłączenie numeru firmy z PIN-em). */
export async function metaRegisterNumberDetailed(
  phoneNumberId: string,
  token: string,
  pin: string,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await graph(`${encodeURIComponent(phoneNumberId)}/register`, token, {
      method: 'POST',
      json: { messaging_product: 'whatsapp', pin },
    })
    return r.ok ? { ok: true } : { ok: false, error: `Meta ${r.status}: ${str(obj(r.data.error).message) || 'error'}` }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

// ── SMSAPI ──────────────────────────────────────────────────────────────────

export async function smsapiSend(o: {
  token: string
  from?: string | null
  to: string
  body: string
}): Promise<SendResult> {
  const d = phoneDigits(o.to)
  if (!d) return { ok: false, error: 'bad_phone' }
  const r = await smsapiDeliver({ token: o.token, from: o.from, digits: d, body: o.body })
  return r.ok ? r : { ok: false, error: `SMSAPI ${r.error}` }
}

/** Pobranie załącznika od klienta (wiadomość na numer firmy) – tokenem nadawcy firmy, tylko z serwerów Meta. */
export async function metaFetchMediaWith(
  token: string,
  mediaId: string,
  maxBytes: number,
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  if (!/^\d+$/.test(mediaId)) return null
  try {
    const info = await graph(mediaId, token)
    const url = str(info.data.url)
    if (!info.ok || !isMetaHost(url) || Number(info.data.file_size || 0) > maxBytes) return null
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45_000) })
    if (!res.ok) return null
    const buffer = await res.arrayBuffer()
    if (buffer.byteLength > maxBytes) return null
    return {
      buffer,
      contentType: str(info.data.mime_type) || res.headers.get('content-type') || 'application/octet-stream',
    }
  } catch {
    return null
  }
}

function isMetaHost(url: string): boolean {
  try {
    const u = new URL(url)
    const h = u.hostname.toLowerCase()
    return (
      u.protocol === 'https:' &&
      (h.endsWith('.fbsbx.com') ||
        h === 'lookaside.fbsbx.com' ||
        h.endsWith('.facebook.com') ||
        h.endsWith('.whatsapp.net'))
    )
  } catch {
    return false
  }
}
