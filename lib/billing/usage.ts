import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Licznik zużycia firmy w miesiącu: faktury sprzedaży i kosztowe, wiadomości WhatsApp
 * (odebrane i wysłane) oraz tokeny AI (MiSKA + pozostałe funkcje AI).
 * Służy do podglądu i do doliczania pozycji w fakturach cyklicznych.
 */

export const USAGE_ITEMS = ['sales_invoices', 'cost_invoices', 'whatsapp_in', 'whatsapp_out', 'ai_tokens'] as const
export type UsageItem = (typeof USAGE_ITEMS)[number]

export const USAGE_LABEL: Record<UsageItem, string> = {
  sales_invoices: 'Faktury sprzedaży',
  cost_invoices: 'Faktury kosztowe',
  whatsapp_in: 'Wiadomości WhatsApp odebrane',
  whatsapp_out: 'Wiadomości WhatsApp wysłane',
  ai_tokens: 'Tokeny AI',
}

export const USAGE_UNIT: Record<UsageItem, string> = {
  sales_invoices: 'szt.',
  cost_invoices: 'szt.',
  whatsapp_in: 'szt.',
  whatsapp_out: 'szt.',
  ai_tokens: 'tys. tokenów',
}

export interface UsagePricing {
  sales_invoice_price: number
  cost_invoice_price: number
  whatsapp_in_price: number
  whatsapp_out_price: number
  ai_1k_tokens_price: number
}

export const EMPTY_PRICING: UsagePricing = {
  sales_invoice_price: 0,
  cost_invoice_price: 0,
  whatsapp_in_price: 0,
  whatsapp_out_price: 0,
  ai_1k_tokens_price: 0,
}

const PRICE_KEY: Record<UsageItem, keyof UsagePricing> = {
  sales_invoices: 'sales_invoice_price',
  cost_invoices: 'cost_invoice_price',
  whatsapp_in: 'whatsapp_in_price',
  whatsapp_out: 'whatsapp_out_price',
  ai_tokens: 'ai_1k_tokens_price',
}

export interface UsageCounts {
  sales_invoices: number
  cost_invoices: number
  whatsapp_in: number
  whatsapp_out: number
  ai_input_tokens: number
  ai_output_tokens: number
  ai_tokens: number
}

export interface Period {
  month: string // YYYY-MM
  from: string // YYYY-MM-DD (włącznie)
  to: string // YYYY-MM-DD (wyłącznie: 1. dzień następnego miesiąca)
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/

export function isMonth(m: unknown): m is string {
  return typeof m === 'string' && MONTH.test(m)
}

export function periodOf(month: string): Period {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { month, from: `${month}-01`, to: `${next}-01` }
}

/** Miesiąc poprzedzający datę (YYYY-MM-DD) — za ten okres liczymy zużycie na fakturze. */
export function previousMonth(date: string): string {
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

export function cleanUsageItems(v: unknown): UsageItem[] {
  if (!Array.isArray(v)) return []
  return USAGE_ITEMS.filter(i => v.includes(i))
}

export function cleanPricing(b: Record<string, unknown>): UsagePricing | { error: string } {
  const out = { ...EMPTY_PRICING }
  for (const k of Object.keys(EMPTY_PRICING) as (keyof UsagePricing)[]) {
    const raw = b[k]
    const n = typeof raw === 'string' ? Number(raw.replace(',', '.')) : Number(raw ?? 0)
    if (!Number.isFinite(n) || n < 0 || n > 100000) return { error: 'Cena musi być liczbą od 0 do 100 000' }
    out[k] = Math.round(n * 10000) / 10000
  }
  return out
}

async function count(q: PromiseLike<{ count: number | null; error: { message: string } | null }>) {
  const { count: c, error } = await q
  if (error) {
    // brak tabeli (migracja nie uruchomiona) traktujemy jak zero
    if (/does not exist|Could not find the table|schema cache/i.test(error.message)) return 0
    throw new Error(error.message)
  }
  return c ?? 0
}

async function sumTokens(table: 'ai_assistant_usage' | 'ai_token_usage', companyId: string, p: Period) {
  const supabase = createServiceRoleClient()
  let input = 0
  let output = 0
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from(table)
      .select('input_tokens, output_tokens')
      .eq('company_id', companyId)
      .gte('created_at', p.from)
      .lt('created_at', p.to)
      .range(offset, offset + 999)
    if (error) {
      if (/does not exist|Could not find the table|schema cache/i.test(error.message)) break
      throw new Error(error.message)
    }
    for (const r of data ?? []) {
      input += Number(r.input_tokens ?? 0)
      output += Number(r.output_tokens ?? 0)
    }
    if (!data || data.length < 1000) break
  }
  return { input, output }
}

export async function getUsage(companyId: string, month: string): Promise<UsageCounts> {
  const supabase = createServiceRoleClient()
  const p = periodOf(month)
  const [sales, cost, waIn, waOut, si, other] = await Promise.all([
    count(
      supabase
        .from('sales_invoices')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .neq('status', 'draft')
        .neq('kind', 'PRO')
        .gte('issue_date', p.from)
        .lt('issue_date', p.to),
    ),
    count(
      supabase
        .from('ksef_imported_invoices')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        // po dacie wystawienia, nie dacie wczytania: import archiwum z poprzednich lat
        // nie może nabić licznika bieżącego miesiąca
        .gte('issue_date', p.from)
        .lt('issue_date', p.to),
    ),
    count(
      supabase
        .from('whatsapp_messages')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .eq('direction', 'incoming')
        .gte('created_at', p.from)
        .lt('created_at', p.to),
    ),
    count(
      supabase
        .from('whatsapp_messages')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .eq('direction', 'outgoing')
        .gte('created_at', p.from)
        .lt('created_at', p.to),
    ),
    sumTokens('ai_assistant_usage', companyId, p),
    sumTokens('ai_token_usage', companyId, p),
  ])
  const ai_input_tokens = si.input + other.input
  const ai_output_tokens = si.output + other.output
  return {
    sales_invoices: sales,
    cost_invoices: cost,
    whatsapp_in: waIn,
    whatsapp_out: waOut,
    ai_input_tokens,
    ai_output_tokens,
    ai_tokens: ai_input_tokens + ai_output_tokens,
  }
}

export async function getPricing(companyId: string): Promise<UsagePricing> {
  const { data, error } = await createServiceRoleClient()
    .from('usage_pricing')
    .select('*')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error || !data) return { ...EMPTY_PRICING }
  const out = { ...EMPTY_PRICING }
  for (const k of Object.keys(EMPTY_PRICING) as (keyof UsagePricing)[]) out[k] = Number(data[k] ?? 0)
  return out
}

export interface UsageLine {
  item: UsageItem
  name: string
  unit: string
  quantity: number
  unit_price: number
}

/** Ilość do faktury: tokeny w tysiącach (zaokrąglone w górę do pełnego tysiąca), reszta w sztukach. */
export function usageQuantity(item: UsageItem, u: UsageCounts): number {
  if (item === 'ai_tokens') return Math.ceil(u.ai_tokens / 1000)
  return u[item]
}

/** Pozycje faktury za zużycie; pomija pozycje z zerową ilością lub ceną. */
export function usageLines(items: UsageItem[], u: UsageCounts, pricing: UsagePricing, month: string): UsageLine[] {
  const [y, m] = month.split('-')
  const label = `${m}/${y}`
  const out: UsageLine[] = []
  for (const item of items) {
    const quantity = usageQuantity(item, u)
    const unit_price = pricing[PRICE_KEY[item]]
    if (quantity <= 0 || unit_price <= 0) continue
    out.push({ item, name: `${USAGE_LABEL[item]} (${label})`, unit: USAGE_UNIT[item], quantity, unit_price })
  }
  return out
}

/** Zapis zużycia tokenów z funkcji AI (poza MiSKĄ). Nigdy nie przerywa głównej operacji. */
export async function recordAiTokens(entry: {
  companyId: string | null | undefined
  userId?: string | null
  source: string
  model?: string | null
  usage?: { inputTokens?: number | null; outputTokens?: number | null } | null
}) {
  if (!entry.companyId || !entry.usage) return
  const input = Number(entry.usage.inputTokens ?? 0)
  const output = Number(entry.usage.outputTokens ?? 0)
  if (!input && !output) return
  try {
    await createServiceRoleClient()
      .from('ai_token_usage')
      .insert({
        company_id: entry.companyId,
        user_id: entry.userId ?? null,
        source: entry.source,
        model: entry.model ?? null,
        input_tokens: input,
        output_tokens: output,
      })
  } catch (e) {
    console.error('[ai-usage] nie zapisano zużycia tokenów', e)
  }
}
