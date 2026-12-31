/**
 * Koszty i liczba wiadomości WhatsApp z Meta (pricing_analytics i analytics konta WhatsApp Business).
 * Część bez sieci: parsowanie odpowiedzi Graph API i sumy – testowana w tests/whatsapp-meta-costs.test.ts.
 */

/** Kategorie cennika Meta po polsku (tak jak w WhatsApp Manager). */
export const META_CATEGORY_LABEL: Record<string, string> = {
  SERVICE: 'Obsługa klienta (odpowiedzi)',
  UTILITY: 'Użytkowe (powiadomienia)',
  MARKETING: 'Marketingowe',
  MARKETING_LITE: 'Marketingowe lite',
  AUTHENTICATION: 'Uwierzytelnianie (kody)',
  AUTHENTICATION_INTERNATIONAL: 'Uwierzytelnianie zagraniczne',
  REFERRAL_CONVERSION: 'Z reklam (click-to-WhatsApp)',
}

export const META_PRICING_TYPE_LABEL: Record<string, string> = {
  REGULAR: 'płatne',
  FREE_CUSTOMER_SERVICE: 'bezpłatne (okno 24 h)',
  FREE_ENTRY_POINT: 'bezpłatne (z reklamy)',
}

export interface MetaPricingPoint {
  /** RRRR-MM-DD (UTC) */
  day: string
  category: string
  pricingType: string
  volume: number
  cost: number
}

/** Punkty z `pricing_analytics` (DAILY, wymiary PRICING_CATEGORY i PRICING_TYPE). */
export function parsePricingAnalytics(json: unknown): MetaPricingPoint[] {
  const pa = (json as { pricing_analytics?: { data?: { data_points?: unknown[] }[] } } | null)?.pricing_analytics
  const out: MetaPricingPoint[] = []
  for (const block of pa?.data ?? []) {
    for (const raw of block.data_points ?? []) {
      const p = raw as Record<string, unknown>
      const start = Number(p.start)
      if (!Number.isFinite(start)) continue
      out.push({
        day: new Date(start * 1000).toISOString().slice(0, 10),
        category: String(p.pricing_category ?? 'INNE'),
        pricingType: String(p.pricing_type ?? 'REGULAR'),
        volume: Number(p.volume) || 0,
        cost: Number(p.cost) || 0,
      })
    }
  }
  return out
}

export interface MetaSentPoint {
  day: string
  sent: number
  delivered: number
}

/** Punkty z `analytics` (granularity DAY): wysłane i dostarczone przez Meta. */
export function parseMessagingAnalytics(json: unknown): MetaSentPoint[] {
  const a = (json as { analytics?: { data_points?: unknown[] } } | null)?.analytics
  const out: MetaSentPoint[] = []
  for (const raw of a?.data_points ?? []) {
    const p = raw as Record<string, unknown>
    const start = Number(p.start)
    if (!Number.isFinite(start)) continue
    out.push({
      day: new Date(start * 1000).toISOString().slice(0, 10),
      sent: Number(p.sent) || 0,
      delivered: Number(p.delivered) || 0,
    })
  }
  return out
}

export interface MetaCategoryRow {
  category: string
  label: string
  volume: number
  paid: number
  free: number
  cost: number
}

/** Suma po kategoriach (płatne / bezpłatne, koszt w walucie konta WhatsApp). */
export function sumByCategory(points: MetaPricingPoint[]): MetaCategoryRow[] {
  const map = new Map<string, MetaCategoryRow>()
  for (const p of points) {
    const o = map.get(p.category) ?? {
      category: p.category,
      label: META_CATEGORY_LABEL[p.category] ?? p.category,
      volume: 0,
      paid: 0,
      free: 0,
      cost: 0,
    }
    o.volume += p.volume
    if (p.pricingType === 'REGULAR') o.paid += p.volume
    else o.free += p.volume
    o.cost += p.cost
    map.set(p.category, o)
  }
  return [...map.values()]
    .map(o => ({ ...o, cost: Math.round(o.cost * 10000) / 10000 }))
    .sort((a, b) => b.cost - a.cost || b.volume - a.volume)
}

/** Suma dzienna (koszt i liczba wiadomości) – do zapisu w infra_costs_daily. */
export function sumByDayCategory(
  points: MetaPricingPoint[],
): { day: string; category: string; volume: number; cost: number }[] {
  const map = new Map<string, { day: string; category: string; volume: number; cost: number }>()
  for (const p of points) {
    const key = `${p.day}|${p.category}`
    const o = map.get(key) ?? { day: p.day, category: p.category, volume: 0, cost: 0 }
    o.volume += p.volume
    o.cost += p.cost
    map.set(key, o)
  }
  return [...map.values()]
}

/** Granice miesiąca w sekundach UNIX (UTC); koniec nie później niż teraz. */
export function monthUnixRange(month: string, now = Date.now()): { start: number; end: number } {
  const [y, m] = month.split('-').map(Number)
  const start = Date.UTC(y, m - 1, 1) / 1000
  const end = Math.min(Date.UTC(y, m, 1), now) / 1000
  return { start: Math.floor(start), end: Math.max(Math.floor(start) + 1, Math.floor(end)) }
}
