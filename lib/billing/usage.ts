import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Licznik zużycia firmy w miesiącu i cennik aplikacji (ceny netto, edytowalne w /nimda/rozliczenia):
 * faktury sprzedaży, faktury pobrane z KSeF, faktury kosztowe odczytane przez OCR, wiadomości WhatsApp
 * (odebrane, wysłane w rozmowie, powiadomienia, marketing), tokeny AI, przechowywanie dokumentów
 * i abonament za firmę. Służy do podglądu i do doliczania pozycji w fakturach cyklicznych.
 */

import {
  EMPTY_PRICING,
  PRICE_KEY,
  USAGE_ITEMS,
  USAGE_LABEL,
  USAGE_UNIT,
  type UsageItem,
  type UsagePricing,
} from './pricing'

export * from './pricing'

export interface UsageCounts {
  subscription: number // 1 = firma aktywna w tym miesiącu (nie demo)
  sales_invoices: number
  ksef_invoices: number
  cost_invoices: number
  whatsapp_in: number
  whatsapp_out: number
  whatsapp_notification: number
  whatsapp_marketing: number
  ai_input_tokens: number
  ai_output_tokens: number
  ai_tokens: number
  storage_bytes: number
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

const missingTable = (m: string) => /does not exist|Could not find the (table|function)|schema cache/i.test(m)

/** Wiadomości wychodzące: w rozmowie (darmowe u Meta w oknie 24 h) albo płatne szablony wg kategorii. */
async function countOutgoing(companyId: string, p: Period) {
  const supabase = createServiceRoleClient()
  const base = () =>
    supabase
      .from('whatsapp_messages')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('direction', 'outgoing')
      .gte('created_at', p.from)
      .lt('created_at', p.to)
  const [all, notification, marketing] = await Promise.all([
    count(base()),
    count(base().eq('raw_payload->>wa_category', 'utility')),
    count(base().eq('raw_payload->>wa_category', 'marketing')),
  ])
  return { conversation: Math.max(0, all - notification - marketing), notification, marketing }
}

/** Bajty dokumentów firmy (XML z KSeF, „Moje dokumenty”, załączniki) dodanych przed końcem okresu. */
async function storageBytes(companyId: string, p: Period): Promise<number> {
  const { data, error } = await createServiceRoleClient().rpc('company_storage_bytes', {
    p_company: companyId,
    p_until: `${p.to}T00:00:00Z`,
  })
  if (error) {
    if (missingTable(error.message)) return 0
    throw new Error(error.message)
  }
  return Number(data ?? 0)
}

/** Abonament: firma istniejąca przed końcem okresu, nieusunięta przed jego początkiem, nie konto demo. */
async function subscriptionQuantity(companyId: string, p: Period): Promise<number> {
  const { data, error } = await createServiceRoleClient()
    .from('companies')
    .select('created_at, deleted_at, is_demo, status')
    .eq('id', companyId)
    .maybeSingle()
  if (error || !data) return 0
  if (data.is_demo) return 0
  if (data.status && data.status !== 'active') return 0
  if (data.created_at && String(data.created_at).slice(0, 10) >= p.to) return 0
  if (data.deleted_at && String(data.deleted_at).slice(0, 10) < p.from) return 0
  return 1
}

export async function getUsage(companyId: string, month: string): Promise<UsageCounts> {
  const supabase = createServiceRoleClient()
  const p = periodOf(month)
  const [subscription, sales, ksef, ocr, waIn, waOut, si, other, storage] = await Promise.all([
    subscriptionQuantity(companyId, p),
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
        // podmiot inny / upoważniony (nieprzeniesione do zakupów) nie są fakturami firmy
        .in('subject_type', ['Subject1', 'Subject2'])
        // po dacie wystawienia, nie dacie wczytania: import archiwum z poprzednich lat
        // nie może nabić licznika bieżącego miesiąca
        .gte('issue_date', p.from)
        .lt('issue_date', p.to),
    ),
    count(
      // faktury kosztowe i paragony spoza KSeF, odczytane przez AI (zdjęcie / PDF z WhatsApp lub „Moje dokumenty”)
      supabase
        .from('documents')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .in('document_type', ['invoice', 'cost_invoice', 'receipt'])
        .gte('created_at', p.from)
        .lt('created_at', p.to),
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
    countOutgoing(companyId, p),
    sumTokens('ai_assistant_usage', companyId, p),
    sumTokens('ai_token_usage', companyId, p),
    storageBytes(companyId, p),
  ])
  const ai_input_tokens = si.input + other.input
  const ai_output_tokens = si.output + other.output
  return {
    subscription,
    sales_invoices: sales,
    ksef_invoices: ksef,
    cost_invoices: ocr,
    whatsapp_in: waIn,
    whatsapp_out: waOut.conversation,
    whatsapp_notification: waOut.notification,
    whatsapp_marketing: waOut.marketing,
    ai_input_tokens,
    ai_output_tokens,
    ai_tokens: ai_input_tokens + ai_output_tokens,
    storage_bytes: storage,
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

const GB = 1024 ** 3

/**
 * Ilość do faktury: tokeny w tysiącach (w górę do pełnego tysiąca), przechowywanie w GB
 * (w górę do 0,01 GB), abonament 0/1, reszta w sztukach.
 */
export function usageQuantity(item: UsageItem, u: UsageCounts): number {
  if (item === 'ai_tokens') return Math.ceil(u.ai_tokens / 1000)
  if (item === 'storage_gb') return u.storage_bytes > 0 ? Math.ceil((u.storage_bytes / GB) * 100) / 100 : 0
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
