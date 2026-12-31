/**
 * Komunikacja firmy z JEJ klientami (zadania 28A–28C) – logika bez bazy, wspólna dla PL, SK i UA.
 * Testy: tests/client-comm.test.ts.
 *
 * Zasada nadrzędna: to jest kanał firmy (przedsiębiorcy) do jej klientów. Komunikacja MiSKi i biura
 * rachunkowego (lib/whatsapp/*, numer META_WA_PHONE_NUMBER_ID) to zupełnie inny kanał – nigdy się nie mieszają:
 *  - wysyłka do klienta firmy NIGDY nie idzie z numeru MiSKi (senderViolation),
 *  - wiadomość przychodząca na numer firmy NIGDY nie trafia do MiSKi AI ani do księgowej.
 */
import { CC_COUNTRY } from './country'

export type CommChannel = 'whatsapp' | 'sms' | 'email'
/** own = własny numer firmy, misk = numer dostarczony przez MiSK, manual = wiadomość do wysłania z telefonu przedsiębiorcy. */
export type SenderMode = 'own' | 'misk' | 'manual'
export type Provider = 'meta' | 'smsapi' | 'resend' | 'manual'
export type ChannelStatus = 'active' | 'pending' | 'off'
export type MsgDirection = 'out' | 'in'
export type MsgStatus =
  | 'pending_approval'
  | 'rejected'
  | 'sent'
  | 'delivered'
  | 'read'
  | 'failed'
  | 'manual_ready'
  | 'manual_confirmed'
  | 'received'

export const CHANNELS: CommChannel[] = ['whatsapp', 'sms', 'email']
export const SENDER_MODES: SenderMode[] = ['own', 'misk', 'manual']

/** Zdarzenia, o których firma może powiadamiać klientów (28C). Kolejność = kolejność na ekranie. */
export const EVENTS = [
  'order_received',
  'work_started',
  'work_finished',
  'ready_for_pickup',
  'extra_cost_approval',
  'invoice_issued',
  'payment_due',
  'repair_finished',
  'date_changed',
  'review_request',
] as const
export type CommEvent = (typeof EVENTS)[number]
export const isEvent = (v: unknown): v is CommEvent =>
  typeof v === 'string' && (EVENTS as readonly string[]).includes(v)

/** Zmienne w szablonach: {{name}} itd. Nazwy techniczne są wspólne dla wszystkich wersji; etykiety w texts.ts. */
export const TEMPLATE_VARS = ['name', 'company', 'order', 'vehicle', 'amount', 'date', 'address', 'link'] as const
export type TemplateVar = (typeof TEMPLATE_VARS)[number]
export type TemplateVars = Partial<Record<TemplateVar, string | null | undefined>>

/** Do czego można przypiąć wiadomość. */
export const REF_TYPES = ['invoice', 'order', 'vehicle', 'project', 'offer', 'protocol', 'other'] as const
export type RefType = (typeof REF_TYPES)[number]
export const isRefType = (v: unknown): v is RefType =>
  typeof v === 'string' && (REF_TYPES as readonly string[]).includes(v)

/** Role, które domyślnie mogą pisać do klientów firmy. Księgowa celowo NIE: to kanał przedsiębiorcy, nie biura. */
export const DEFAULT_ALLOWED_ROLES = ['company_owner', 'company_admin', 'invoicer'] as const
export const ROLE_CHOICES = ['company_admin', 'invoicer', 'hr', 'viewer', 'employee', 'accountant'] as const

/** Okno obsługi klienta w WhatsApp: swobodny tekst tylko do 24 h od ostatniej wiadomości klienta (zasada Meta). */
export const WA_WINDOW_MS = 24 * 3600_000
/** Margines bezpieczeństwa: zegar Meta i nasz mogą się różnić. */
const WA_WINDOW_SAFE_MS = 23.5 * 3600_000

export function waWindowOpen(lastInboundAt: string | Date | null | undefined, now: Date = new Date()): boolean {
  if (!lastInboundAt) return false
  const t = new Date(lastInboundAt).getTime()
  if (!Number.isFinite(t)) return false
  return now.getTime() - t < WA_WINDOW_SAFE_MS && t <= now.getTime() + 60_000
}

// ── Telefony ────────────────────────────────────────────────────────────────

/**
 * Numer klienta w E.164 (+…). Numer krajowy bez kierunkowego dostaje kierunkowy kraju tej wersji programu.
 * Zwraca null dla niepoprawnego numeru.
 */
export function normalizeCustomerPhone(
  input: unknown,
  cc: string = CC_COUNTRY.phoneCc,
  localDigits: number = CC_COUNTRY.phoneLocalDigits,
): string | null {
  if (typeof input !== 'string') return null
  let s = input
    .trim()
    .replace(/^(whatsapp|sms|tel):/i, '')
    .replace(/[\s\-().\/]/g, '')
  if (!s) return null
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (!/^\+?\d+$/.test(s)) return null
  if (s.startsWith('+')) {
    const d = s.slice(1)
    return d.length >= 8 && d.length <= 15 ? `+${d}` : null
  }
  // Krajowy z zerem na początku (SK 09xx…, UA 0xx…)
  if (s.startsWith('0') && s.length === localDigits + 1) s = s.slice(1)
  if (s.length === localDigits) return `+${cc}${s}`
  if (s.startsWith(cc) && s.length === cc.length + localDigits) return `+${s}`
  return null
}

export const phoneDigits = (e164: string | null | undefined) => (e164 ? e164.replace(/\D/g, '') : '')

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const s = input.trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 200 ? s : null
}

/** Link do ręcznej wysyłki z telefonu przedsiębiorcy (tryb 3). */
export function manualLink(channel: CommChannel, to: string, text: string, subject?: string): string | null {
  if (channel === 'whatsapp') {
    const d = phoneDigits(to)
    return d ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : null
  }
  if (channel === 'sms') {
    const d = phoneDigits(to)
    // „?&body=” działa i na Androidzie, i na iPhonie
    return d ? `sms:+${d}?&body=${encodeURIComponent(text)}` : null
  }
  const e = normalizeEmail(to)
  return e ? `mailto:${e}?subject=${encodeURIComponent(subject ?? '')}&body=${encodeURIComponent(text)}` : null
}

// ── Szablony ────────────────────────────────────────────────────────────────

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g

/** Wstawia zmienne do szablonu. Zwraca też listę zmiennych, których zabrakło (do podświetlenia w podglądzie). */
export function renderTemplate(body: string, vars: TemplateVars): { text: string; missing: TemplateVar[] } {
  const missing = new Set<TemplateVar>()
  const text = body.replace(VAR_RE, (whole, key: string) => {
    if (!(TEMPLATE_VARS as readonly string[]).includes(key)) return whole
    const v = vars[key as TemplateVar]
    if (v === null || v === undefined || String(v).trim() === '') {
      missing.add(key as TemplateVar)
      return ''
    }
    return String(v)
  })
  // Po pustych zmiennych zostają podwójne spacje i „ ,” – sprzątamy
  return {
    text: text
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/ +([,.!?])/g, '$1')
      .trim(),
    missing: [...missing],
  }
}

/** Zmienne użyte w szablonie (w kolejności) – do parametrów zatwierdzonego szablonu WhatsApp. */
export function templateVarsUsed(body: string): TemplateVar[] {
  const out: TemplateVar[] = []
  for (const m of body.matchAll(VAR_RE)) {
    const k = m[1] as TemplateVar
    if ((TEMPLATE_VARS as readonly string[]).includes(k) && !out.includes(k)) out.push(k)
  }
  return out
}

/**
 * Klucz „to samo zdarzenie” – unikalny w firmie (indeks w bazie), więc powiadomienie nie wyjdzie dwa razy,
 * nawet przy dwóch kliknięciach naraz albo ponowionym cronie.
 */
export function eventDedupeKey(e: {
  event: string
  contractorKey: string
  refType?: string | null
  refId?: string | null
  refLabel?: string | null
  extra?: string | null
}): string {
  const ref = e.refId || (e.refLabel ? e.refLabel.trim().toLowerCase().replace(/\s+/g, ' ') : '') || '-'
  return ['ev', e.event, e.contractorKey, e.refType || '-', ref, e.extra || ''].join('|').slice(0, 400)
}

// ── Nadawca i trasa wysyłki ─────────────────────────────────────────────────

export interface ChannelConfig {
  company_id: string
  channel: CommChannel
  mode: SenderMode
  provider: Provider
  status: ChannelStatus
  sender_number: string | null
  sender_name: string | null
  provider_ref: string | null
}

/** Numery i identyfikatory MiSKi/biura – z nich firma nigdy nie pisze do swoich klientów. */
export interface ReservedSenders {
  phoneNumberIds: string[]
  numbers: string[]
}

/**
 * Twarda kontrola przed każdą wysyłką API: nadawca musi należeć do TEJ firmy, być aktywny
 * i nie może być numerem MiSKi. Zwraca powód blokady albo null.
 */
export function senderViolation(
  companyId: string,
  cfg: ChannelConfig | null | undefined,
  reserved: ReservedSenders,
): string | null {
  if (!cfg) return 'no_sender'
  if (!companyId || cfg.company_id !== companyId) return 'wrong_company'
  if (cfg.status !== 'active') return 'inactive'
  if (cfg.mode === 'manual' || cfg.provider === 'manual') return 'manual'
  const ref = (cfg.provider_ref ?? '').trim()
  if (ref && reserved.phoneNumberIds.filter(Boolean).includes(ref)) return 'reserved'
  const num = phoneDigits(cfg.sender_number)
  if (num && reserved.numbers.map(phoneDigits).filter(Boolean).includes(num)) return 'reserved'
  if (cfg.channel === 'whatsapp' && !ref && !num) return 'no_sender'
  return null
}

export type Route =
  | { kind: 'api' }
  | { kind: 'api_template'; template: string }
  | { kind: 'manual'; reason: 'mode' | 'window' | 'inactive' | 'no_sender' }

/**
 * Jak wysłać: API (tekst), API (zatwierdzony szablon WhatsApp poza oknem 24 h) albo ręcznie z telefonu.
 * Ręcznie NIGDY nie oznacza „dostarczono” – status manual_ready, a po potwierdzeniu manual_confirmed.
 */
export function decideRoute(o: {
  channel: CommChannel
  cfg: ChannelConfig | null | undefined
  companyId: string
  reserved: ReservedSenders
  windowOpen: boolean
  waTemplate?: string | null
}): Route {
  if (o.channel === 'email') return { kind: 'api' }
  const v = senderViolation(o.companyId, o.cfg, o.reserved)
  if (v === 'manual') return { kind: 'manual', reason: 'mode' }
  if (v === 'inactive') return { kind: 'manual', reason: 'inactive' }
  if (v) return { kind: 'manual', reason: 'no_sender' }
  if (o.channel === 'sms') return { kind: 'api' }
  if (o.windowOpen) return { kind: 'api' }
  if (o.waTemplate) return { kind: 'api_template', template: o.waTemplate }
  return { kind: 'manual', reason: 'window' }
}

// ── Statusy ─────────────────────────────────────────────────────────────────

const RANK: Record<string, number> = {
  pending_approval: 0,
  manual_ready: 1,
  sent: 2,
  manual_confirmed: 2,
  delivered: 3,
  read: 4,
}

/** Statusy od dostawcy przychodzą w różnej kolejności – „dostarczono” nie może cofnąć „przeczytano”. */
export function mergeStatus(current: string, incoming: string): string {
  if (incoming === 'failed') return current === 'read' || current === 'delivered' ? current : 'failed'
  if (current === 'failed') return incoming === 'delivered' || incoming === 'read' ? incoming : current
  const a = RANK[current] ?? -1
  const b = RANK[incoming] ?? -1
  return b > a ? incoming : current
}

/** Status dostawcy (Meta) → nasz. */
export function providerStatus(s: string): MsgStatus | null {
  const v = s.toLowerCase()
  if (v === 'read') return 'read'
  if (v === 'delivered') return 'delivered'
  if (v === 'sent' || v === 'accepted' || v === 'queued' || v === 'sending') return 'sent'
  if (v === 'failed' || v === 'undelivered') return 'failed'
  return null
}

// ── Uprawnienia ─────────────────────────────────────────────────────────────

export function canSendAs(
  role: string | null | undefined,
  allowedRoles: readonly string[] | null | undefined,
  isSuperAdmin = false,
): boolean {
  if (isSuperAdmin) return false // superadmin nie pisze do klientów firm w ich imieniu
  if (role === 'company_owner') return true
  const allowed = allowedRoles && allowedRoles.length ? allowedRoles : DEFAULT_ALLOWED_ROLES
  return !!role && allowed.includes(role)
}

/** Ustawienia (numery, szablony, uprawnienia) zmienia tylko Właściciel albo Administrator firmy. */
export const canManage = (role: string | null | undefined) => role === 'company_owner' || role === 'company_admin'

// ── Kontrahent ──────────────────────────────────────────────────────────────

/**
 * Klucz kontrahenta – ten sam co na liście Kontrahenci (app/api/invoicing/contractors): nip:…, tax:…, name:….
 * Dzięki temu „Komunikacja” rozszerza istniejącą kartotekę, a nie tworzy drugiej bazy klientów.
 */
export function contractorKey(o: { nip?: string | null; taxId?: string | null; name?: string | null }): string | null {
  const nip = o.nip ? String(o.nip).replace(/\D/g, '') : ''
  if (nip) return `nip:${nip}`
  const tax = o.taxId ? String(o.taxId).replace(/\D/g, '') : ''
  if (tax) return `tax:${tax}`
  const name = (o.name ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  return name ? `name:${name}` : null
}

export function isContractorKey(v: unknown): v is string {
  return typeof v === 'string' && /^(nip|tax|name|phone):.{1,200}$/.test(v)
}

/** Koszt szacunkowy wiadomości wg stawek firmy (ręcznie i e-mail = 0). */
export function estimateCost(
  channel: CommChannel,
  route: Route['kind'],
  prices: { price_sms?: number | null; price_wa?: number | null; price_wa_template?: number | null },
): number {
  if (route === 'manual' || channel === 'email') return 0
  if (channel === 'sms') return Number(prices.price_sms ?? 0) || 0
  if (route === 'api_template') return Number(prices.price_wa_template ?? prices.price_wa ?? 0) || 0
  return Number(prices.price_wa ?? 0) || 0
}

/** Początek bieżącego miesiąca (UTC) – licznik limitu wiadomości. */
export function monthStart(now: Date = new Date()): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}
