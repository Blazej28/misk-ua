import { round2 } from '@/lib/utils'
import { getNbpRateBefore } from '@/lib/si-msk/nbp-usd'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { META_GRAPH_VERSION } from '@/lib/whatsapp/meta'
import {
  type MetaCategoryRow,
  type MetaPricingPoint,
  monthUnixRange,
  parseMessagingAnalytics,
  parsePricingAnalytics,
  sumByCategory,
} from '@/lib/whatsapp/meta-costs-core'

/**
 * WhatsApp MiSKi: ile wiadomości i ile to kosztuje (Meta) – Panel superadmina → „WhatsApp: wiadomości i koszty”
 * oraz dzienne koszty Meta w „Koszt własny MiSK” (infra_costs_daily, dostawca meta_whatsapp).
 * Dane z Meta: GET /{WABA}?fields=pricing_analytics… i analytics… (token META_WA_ACCESS_TOKEN, konto META_WA_BUSINESS_ACCOUNT_ID).
 */

const GRAPH = 'https://graph.facebook.com'

export function metaCostsConfigured(): boolean {
  return !!(process.env.META_WA_ACCESS_TOKEN && process.env.META_WA_BUSINESS_ACCOUNT_ID)
}

async function graphWaba(fields: string): Promise<unknown> {
  const waba = process.env.META_WA_BUSINESS_ACCOUNT_ID
  const token = process.env.META_WA_ACCESS_TOKEN
  if (!waba || !token) throw new Error('Brak META_WA_BUSINESS_ACCOUNT_ID albo META_WA_ACCESS_TOKEN w Vercelu')
  const url = `${GRAPH}/${META_GRAPH_VERSION}/${encodeURIComponent(waba)}?fields=${encodeURIComponent(fields)}`
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } }
  if (!res.ok) throw new Error(`Meta ${res.status}: ${json.error?.message?.slice(0, 160) ?? 'błąd'}`)
  return json
}

/** Waluta konta WhatsApp Business (ustawiona przy metodzie płatności); bez niej Meta liczy w USD. */
async function wabaCurrency(): Promise<string> {
  try {
    const j = (await graphWaba('currency')) as { currency?: string }
    return (j.currency || 'USD').toUpperCase()
  } catch {
    return 'USD'
  }
}

async function pricingPoints(start: number, end: number): Promise<MetaPricingPoint[]> {
  const f =
    `pricing_analytics.start(${start}).end(${end}).granularity(DAILY)` +
    `.dimensions(["PRICING_CATEGORY","PRICING_TYPE"])`
  return parsePricingAnalytics(await graphWaba(f))
}

/** Kurs waluty konta na zł i na USD (NBP z dnia poprzedniego). */
async function rates(currency: string, day: string): Promise<{ pln: number; usd: number }> {
  const usdPln = (await getNbpRateBefore('USD', day)).rate
  const curPln = currency === 'PLN' ? 1 : (await getNbpRateBefore(currency, day)).rate
  return { pln: curPln, usd: curPln / usdPln }
}

export interface MetaWhatsAppSync {
  days: number
  rows: number
  error?: string
  skipped?: string
}

/** Koszty Meta za ostatnie dni do infra_costs_daily (dostawca meta_whatsapp, usługa = kategoria, quantity = liczba wiadomości). */
export async function syncMetaWhatsApp(days: string[]): Promise<MetaWhatsAppSync> {
  if (!metaCostsConfigured()) return { days: 0, rows: 0, skipped: 'Brak konfiguracji Meta WhatsApp' }
  if (!days.length) return { days: 0, rows: 0 }
  const sorted = [...days].sort()
  const start = Date.parse(`${sorted[0]}T00:00:00Z`) / 1000
  const end = Math.floor(Date.now() / 1000)
  const [points, currency] = await Promise.all([pricingPoints(start, end), wabaCurrency()])
  const { usd } = await rates(currency, sorted[sorted.length - 1])
  const sb = createServiceRoleClient()
  let rows = 0
  for (const day of sorted) {
    const del = await sb.from('infra_costs_daily').delete().eq('provider', 'meta_whatsapp').eq('day', day)
    if (del.error) throw new Error(del.error.message)
    const cats = sumByCategory(points.filter(p => p.day === day)).filter(c => c.volume > 0 || c.cost > 0)
    if (!cats.length) continue
    const { error } = await sb.from('infra_costs_daily').insert(
      cats.map(c => ({
        day,
        provider: 'meta_whatsapp',
        service: c.label,
        kind: 'run',
        amount_usd: Math.round(c.cost * usd * 1_000_000) / 1_000_000,
        quantity: c.volume,
        details: { category: c.category, paid: c.paid, free: c.free, cost: c.cost, currency },
        updated_at: new Date().toISOString(),
      })),
    )
    if (error) throw new Error(error.message)
    rows += cats.length
  }
  return { days: sorted.length, rows }
}

export interface WhatsAppCompanyRow {
  company_id: string | null
  name: string
  incoming: number
  outgoing: number
  /** Część kosztu Meta wg udziału w wiadomościach wychodzących (szacunek), zł */
  est_cost_pln: number
}

export interface WhatsAppCostReport {
  month: string
  /** Nasz numer MiSKi (META_WA_DISPLAY_NUMBER) */
  number: string | null
  ours: { incoming: number; outgoing: number; phones: number }
  meta: {
    configured: boolean
    error: string | null
    currency: string
    /** Kurs waluty konta na zł (NBP) */
    rate_pln: number
    sent: number | null
    delivered: number | null
    volume: number
    paid: number
    free: number
    cost: number
    cost_pln: number
    categories: MetaCategoryRow[]
  }
  companies: WhatsAppCompanyRow[]
}

async function monthMessages(month: string) {
  const sb = createServiceRoleClient()
  const [y, m] = month.split('-').map(Number)
  const from = new Date(Date.UTC(y, m - 1, 1)).toISOString()
  const to = new Date(Date.UTC(y, m, 1)).toISOString()
  const rows: { company_id: string | null; direction: string; user_phone: string | null }[] = []
  for (let a = 0; ; a += 1000) {
    const { data, error } = await sb
      .from('whatsapp_messages')
      .select('company_id, direction, user_phone')
      .gte('created_at', from)
      .lt('created_at', to)
      .order('created_at')
      .order('id')
      .range(a, a + 999)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as typeof rows))
    if (!data || data.length < 1000 || a > 200_000) break
  }
  return rows
}

export async function whatsappCostReport(month: string): Promise<WhatsAppCostReport> {
  const msgs = await monthMessages(month)
  const per = new Map<string, { incoming: number; outgoing: number }>()
  const phones = new Set<string>()
  let incoming = 0
  let outgoing = 0
  for (const r of msgs) {
    const key = r.company_id ?? ''
    const o = per.get(key) ?? { incoming: 0, outgoing: 0 }
    if (r.direction === 'incoming') {
      o.incoming++
      incoming++
    } else {
      o.outgoing++
      outgoing++
    }
    per.set(key, o)
    if (r.user_phone) phones.add(r.user_phone)
  }

  const meta: WhatsAppCostReport['meta'] = {
    configured: metaCostsConfigured(),
    error: null,
    currency: 'USD',
    rate_pln: 0,
    sent: null,
    delivered: null,
    volume: 0,
    paid: 0,
    free: 0,
    cost: 0,
    cost_pln: 0,
    categories: [],
  }
  if (meta.configured) {
    const { start, end } = monthUnixRange(month)
    try {
      const [points, sentJson, currency] = await Promise.all([
        pricingPoints(start, end),
        graphWaba(`analytics.start(${start}).end(${end}).granularity(DAY)`).catch(() => null),
        wabaCurrency(),
      ])
      meta.currency = currency
      meta.categories = sumByCategory(points)
      meta.volume = meta.categories.reduce((a, c) => a + c.volume, 0)
      meta.paid = meta.categories.reduce((a, c) => a + c.paid, 0)
      meta.free = meta.categories.reduce((a, c) => a + c.free, 0)
      meta.cost = Math.round(meta.categories.reduce((a, c) => a + c.cost, 0) * 10000) / 10000
      if (sentJson) {
        const s = parseMessagingAnalytics(sentJson)
        meta.sent = s.reduce((a, p) => a + p.sent, 0)
        meta.delivered = s.reduce((a, p) => a + p.delivered, 0)
      }
      const day = new Date(Math.min(end * 1000, Date.now())).toISOString().slice(0, 10)
      meta.rate_pln = (await rates(currency, day)).pln
      meta.cost_pln = round2(meta.cost * meta.rate_pln)
    } catch (e) {
      meta.error = (e as Error).message.slice(0, 200)
    }
  }

  const ids = [...per.keys()].filter(Boolean)
  const names = new Map<string, string>()
  if (ids.length) {
    const { data } = await createServiceRoleClient().from('companies').select('id, name').in('id', ids)
    for (const c of data ?? []) names.set(c.id as string, (c.name as string) ?? '')
  }
  const companies: WhatsAppCompanyRow[] = [...per.entries()]
    .map(([id, v]) => ({
      company_id: id || null,
      name: id ? (names.get(id) ?? id) : 'Без компанії (номер без облікового запису, вибір компанії)',
      incoming: v.incoming,
      outgoing: v.outgoing,
      est_cost_pln: outgoing ? round2((meta.cost_pln * v.outgoing) / outgoing) : 0,
    }))
    .sort((a, b) => b.outgoing + b.incoming - (a.outgoing + a.incoming))

  return {
    month,
    number: process.env.META_WA_DISPLAY_NUMBER || null,
    ours: { incoming, outgoing, phones: phones.size },
    meta,
    companies,
  }
}
