import { round2 } from '@/lib/utils'
/**
 * Rozliczanie komunikacji firm z klientami (28E) – czyste funkcje, bez bazy. IDENTYCZNE w PL/SK/UA
 * (różnice krajowe są w lib/client-comm/country.ts i lib/comm-billing/texts.ts).
 *
 * Zasada: klient płaci cenę z cennika MiSK (comm_rates), a rzeczywisty koszt dostawcy zapisujemy osobno.
 * Meta podaje tylko, czy wiadomość była płatna i w jakiej kategorii (webhook statusu → pricing). Dlatego: przed wysyłką blokada wg cennika, po statusie korekta.
 */

export type BillChannel = 'whatsapp' | 'sms'
export type BillCategory = 'service' | 'utility' | 'marketing' | 'authentication' | 'sms'
export type PlanCode = 'basic' | 'business' | 'business_plus'

export const BILL_CATEGORIES: BillCategory[] = ['service', 'utility', 'marketing', 'authentication', 'sms']
export const PLAN_CODES: PlanCode[] = ['basic', 'business', 'business_plus']

export interface RateRow {
  id: string
  plan: PlanCode | '*'
  channel: BillChannel
  country: string
  category: BillCategory
  provider_cost: number
  cost_currency: string
  client_price: number | null
  margin_pct: number | null
  valid_from: string
  valid_to: string | null
  active: boolean
}

export interface BillingSettings {
  enabled: boolean
  /** Kurs 1 jednostki waluty dostawcy w walucie wersji (np. USD → PLN). */
  fx: Record<string, number>
  /** Dzienny limit kosztów dostawców ponoszonych przez MiSK (Business Plus, wszystkie firmy razem); 0 = bez limitu. */
  globalDailyCap: number
  /** Wiadomość bez statusu doręczenia po tylu godzinach rozliczamy jako doręczoną. */
  settleAfterHours: number
}

export const DEFAULT_BILLING_SETTINGS: BillingSettings = {
  enabled: false,
  fx: { USD: 0, EUR: 0 },
  globalDailyCap: 0,
  settleAfterHours: 48,
}

const num = (v: unknown, d = 0) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : d
}

export function parseBillingSettings(raw: unknown, localCurrency: string): BillingSettings {
  let v: Record<string, unknown> = {}
  try {
    v =
      typeof raw === 'string' ? JSON.parse(raw) : raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  } catch {
    v = {}
  }
  const fx: Record<string, number> = { [localCurrency]: 1 }
  if (v.fx && typeof v.fx === 'object') {
    for (const [k, x] of Object.entries(v.fx as Record<string, unknown>)) {
      const n = num(x)
      if (/^[A-Z]{3}$/.test(k) && n > 0) fx[k] = n
    }
  }
  fx[localCurrency] = 1
  return {
    enabled: v.enabled === true,
    fx,
    globalDailyCap: Math.max(0, num(v.globalDailyCap)),
    settleAfterHours: Math.min(24 * 14, Math.max(1, num(v.settleAfterHours, 48))),
  }
}

export { round2 }
export const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000

/** Wariant usługi wynikający z trybu nadawcy kanału (28A): własny numer / numer od MiSK / ręcznie. */
export function planForMode(mode: string | null | undefined): PlanCode {
  if (mode === 'misk') return 'business_plus'
  if (mode === 'own') return 'business'
  return 'basic'
}

/** Kraj odbiorcy z numeru E.164 (+48…). Nieznany = '*'. */
const PREFIXES: [string, string][] = [
  ['380', 'UA'],
  ['421', 'SK'],
  ['420', 'CZ'],
  ['48', 'PL'],
  ['49', 'DE'],
  ['43', 'AT'],
  ['36', 'HU'],
  ['44', 'GB'],
  ['1', 'US'],
]
export function recipientCountry(phone: string | null | undefined): string {
  const d = String(phone ?? '').replace(/\D/g, '')
  for (const [p, c] of PREFIXES) if (d.startsWith(p)) return c
  return '*'
}

/** Kategoria rozliczenia: SMS; WhatsApp w oknie 24 h = obsługa (u Meta od 1.10.2026 płatna ponad 1000 w miesiącu na numer); szablon = użytkowy albo marketing. */
export function billCategory(
  channel: BillChannel,
  routeKind: 'api' | 'api_template',
  purpose?: string | null,
): BillCategory {
  if (channel === 'sms') return 'sms'
  if (routeKind === 'api') return 'service'
  if (purpose === 'marketing') return 'marketing'
  return 'utility'
}

/** Kategoria z webhooka Meta (pricing.category) → nasza. */
export function metaCategory(c: string | null | undefined): BillCategory | null {
  const s = String(c ?? '').toLowerCase()
  if (s === 'marketing' || s === 'marketing_lite') return 'marketing'
  if (s === 'utility') return 'utility'
  if (s === 'authentication' || s === 'authentication_international') return 'authentication'
  if (s === 'service' || s === 'referral_conversion') return 'service'
  return null
}

const GSM7 = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/
/** Liczba części SMS (GSM-7: 160/153 znaki, z polskimi znakami UCS-2: 70/67). */
export function smsSegments(text: string): number {
  const t = text ?? ''
  if (!t.length) return 1
  const gsm = GSM7.test(t)
  if (gsm) {
    const ext = (t.match(/[\^{}\\[~\]|€]/g) ?? []).length
    const len = t.length + ext
    return len <= 160 ? 1 : Math.ceil(len / 153)
  }
  const len = [...t].length
  return len <= 70 ? 1 : Math.ceil(len / 67)
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Stawka dla wiadomości: najpierw wariant + kraj, potem wariant + '*', potem '*' + kraj, potem '*' + '*'.
 * Tylko aktywne i obowiązujące w dniu wysyłki; przy kilku – najnowsza valid_from.
 */
export function pickRate(
  rates: RateRow[],
  q: { plan: PlanCode; channel: BillChannel; category: BillCategory; country: string; at?: Date },
): RateRow | null {
  const day = dayOf(q.at ?? new Date())
  const ok = rates.filter(
    r =>
      r.active &&
      r.channel === q.channel &&
      r.category === q.category &&
      r.valid_from <= day &&
      (!r.valid_to || r.valid_to >= day),
  )
  const order: [string, string][] = [
    [q.plan, q.country],
    [q.plan, '*'],
    ['*', q.country],
    ['*', '*'],
  ]
  for (const [plan, country] of order) {
    const hit = ok
      .filter(r => r.plan === plan && r.country === country)
      .sort((a, b) => (a.valid_from < b.valid_from ? 1 : -1))[0]
    if (hit) return hit
  }
  return null
}

/** Koszt dostawcy w walucie wersji (null = brak kursu dla waluty dostawcy). */
export function costLocal(cost: number, currency: string, fx: Record<string, number>): number | null {
  if (!cost) return 0
  const rate = fx[currency]
  return rate && rate > 0 ? cost * rate : null
}

/** Cena dla klienta za 1 jednostkę: stała cena z cennika albo koszt dostawcy × (1 + marża %). */
export function unitPrice(rate: RateRow, fx: Record<string, number>): number | null {
  if (rate.client_price != null && Number.isFinite(Number(rate.client_price))) return round4(Number(rate.client_price))
  if (rate.margin_pct == null) return null
  const c = costLocal(Number(rate.provider_cost), rate.cost_currency, fx)
  if (c == null) return null
  return round4(c * (1 + Number(rate.margin_pct) / 100))
}

export interface Quote {
  plan: PlanCode
  category: BillCategory
  country: string
  units: number
  unitPrice: number
  price: number
  rateId: string | null
  /** Szacowany koszt dostawcy (waluta dostawcy) – ponosi go MiSK tylko w Business Plus */
  providerCost: number
  providerCurrency: string
}

/**
 * Wycena wiadomości przed wysyłką. Zwraca null, gdy brak stawki:
 *  - Business Plus bez stawki NIE wysyła automatycznie (MiSK nie dopłaca do kosztów dostawcy),
 *  - Business bez stawki = 0 (firma płaci dostawcy sama, MiSK nie ma kosztu).
 */
export function quote(
  rates: RateRow[],
  fx: Record<string, number>,
  q: { plan: PlanCode; channel: BillChannel; category: BillCategory; country: string; units: number; at?: Date },
): Quote | null {
  const r = pickRate(rates, q)
  if (!r) {
    if (q.plan === 'business_plus') return null
    return {
      plan: q.plan,
      category: q.category,
      country: q.country,
      units: q.units,
      unitPrice: 0,
      price: 0,
      rateId: null,
      providerCost: 0,
      providerCurrency: 'USD',
    }
  }
  const up = unitPrice(r, fx)
  if (up == null) return null
  return {
    plan: q.plan,
    category: q.category,
    country: q.country,
    units: q.units,
    unitPrice: up,
    price: round4(up * q.units),
    rateId: r.id,
    providerCost: round4(Number(r.provider_cost) * q.units),
    providerCurrency: r.cost_currency,
  }
}

export type BlockReason =
  | 'blocked'
  | 'balance'
  | 'daily_limit'
  | 'monthly_limit'
  | 'hourly_messages'
  | 'daily_messages'
  | 'no_rate'
  | 'global_cap'

/** Limity liczby wiadomości (masowa wysyłka) – liczniki z ostatniej godziny i doby. */
export function messageLimitHit(
  w: { hourly_messages: number; daily_messages: number },
  sentLastHour: number,
  sentToday: number,
): BlockReason | null {
  if (w.hourly_messages > 0 && sentLastHour >= w.hourly_messages) return 'hourly_messages'
  if (w.daily_messages > 0 && sentToday >= w.daily_messages) return 'daily_messages'
  return null
}

/**
 * Rozliczenie po statusie dostawcy. Zwraca cenę końcową i różnicę do blokady (ujemna = dopłata, dodatnia = zwrot).
 *  - failed/undelivered → zwrot całej blokady,
 *  - Meta billable=false (np. szablon w otwartym oknie) → cena kategorii „obsługa”,
 *  - Meta inna kategoria niż zakładana (np. Meta uznała szablon za marketing) → cena tej kategorii.
 */
export function settle(o: { hold: number; status: 'delivered' | 'failed'; finalPrice?: number | null }): {
  price: number
  diff: number
} {
  if (o.status === 'failed') return { price: 0, diff: round4(o.hold) }
  const price = o.finalPrice == null ? o.hold : round4(o.finalPrice)
  return { price, diff: round4(o.hold - price) }
}

/** Czy wysłać ostrzeżenie o niskim saldzie (raz na dobę, gdy saldo spadło do progu albo niżej). */
export function shouldWarnLow(
  balance: number,
  threshold: number,
  lastWarnedAt: string | null | undefined,
  now: Date = new Date(),
): boolean {
  if (threshold <= 0 || balance > threshold) return false
  if (!lastWarnedAt) return true
  return now.getTime() - new Date(lastWarnedAt).getTime() > 24 * 3600 * 1000
}

export const monthKey = (d: Date = new Date()) => d.toISOString().slice(0, 7)

/** Statystyka firmy: przychód (ceny + pakiety), koszt dostawców MiSK, marża. */
export interface StatRow {
  company_id: string
  messages: number
  revenue: number
  packages: number
  cost: number
  costMissing: number
  margin: number
}

export function addStat(
  m: Map<string, StatRow>,
  companyId: string,
  add: Partial<Omit<StatRow, 'company_id' | 'margin'>>,
) {
  const r = m.get(companyId) ?? {
    company_id: companyId,
    messages: 0,
    revenue: 0,
    packages: 0,
    cost: 0,
    costMissing: 0,
    margin: 0,
  }
  r.messages += add.messages ?? 0
  r.revenue = round2(r.revenue + (add.revenue ?? 0))
  r.packages = round2(r.packages + (add.packages ?? 0))
  r.cost = round2(r.cost + (add.cost ?? 0))
  r.costMissing += add.costMissing ?? 0
  r.margin = round2(r.revenue + r.packages - r.cost)
  m.set(companyId, r)
}
