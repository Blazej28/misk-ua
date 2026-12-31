import { createServiceRoleClient } from '@/lib/supabase/server'
import { costUsd, pricedModel } from '@/lib/si-msk/pricing'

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

/**
 * Od tego dnia liczymy zużycie i koszty komunikacji (decyzja właściciela z 22.12.2026: wcześniej były próby).
 * Historia zostaje w bazie, tylko nie wchodzi do liczników pakietów i raportów kosztów MiSKi.
 */
export const COUNTING_START = '2026-12-22'

/** Okres bez dni sprzed COUNTING_START (wcześniejszy miesiąc wychodzi pusty: from po to). */
export const countedPeriod = <T extends { from: string }>(p: T): T =>
  p.from < COUNTING_START ? { ...p, from: COUNTING_START } : p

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

async function sumTokens(table: 'ai_assistant_usage' | 'ai_token_usage', companyId: string, period: Period) {
  const p = countedPeriod(period)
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
      .order('id')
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

/** Wiadomości wychodzące: w rozmowie (okno 24 h) albo szablony wg kategorii; bez niedostarczonych – Meta ich nie liczy. */
export async function countOutgoing(companyId: string, period: Period) {
  const p = countedPeriod(period)
  const supabase = createServiceRoleClient()
  const base = () =>
    supabase
      .from('whatsapp_messages')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .eq('direction', 'outgoing')
      .not('status', 'in', '(failed,queued,sending)')
      .gte('created_at', p.from)
      .lt('created_at', p.to)
  const [all, notification, marketing] = await Promise.all([
    count(base()),
    count(base().eq('raw_payload->>wa_category', 'utility')),
    count(base().eq('raw_payload->>wa_category', 'marketing')),
  ])
  return { conversation: Math.max(0, all - notification - marketing), notification, marketing }
}

/** Pytania do MiSKi (aplikacja i WhatsApp), na które odpowiedziała; nieudane nie mają zapisanych tokenów. */
export async function countQuestions(companyId: string, period: Period): Promise<number> {
  const p = countedPeriod(period)
  return count(
    createServiceRoleClient()
      .from('ai_assistant_usage')
      .select('id', { count: 'exact', head: true })
      .eq('company_id', companyId)
      .not('output_tokens', 'is', null)
      .gte('created_at', p.from)
      .lt('created_at', p.to),
  )
}

/** Dokumenty (bez pobranych z KSeF) i zdjęcia dodane przez firmę w okresie. */
export async function countFiles(companyId: string, period: Period): Promise<{ docs: number; photos: number }> {
  const p = countedPeriod(period)
  const { data, error } = await createServiceRoleClient()
    .rpc('company_file_counts', {
      p_company: companyId,
      p_from: `${p.from}T00:00:00Z`,
      p_until: `${p.to}T00:00:00Z`,
    })
    .single()
  if (error) {
    if (missingTable(error.message)) return { docs: 0, photos: 0 }
    throw new Error(error.message)
  }
  const r = data as { docs: number; photos: number }
  return { docs: Number(r.docs) || 0, photos: Number(r.photos) || 0 }
}

/** Bajty dokumentów firmy (XML z KSeF, „Moje dokumenty”, załączniki) dodanych przed końcem okresu. */
export async function storageBytes(companyId: string, p: Period): Promise<number> {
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
  const counted = countedPeriod(p)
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
        .gte('created_at', counted.from)
        .lt('created_at', p.to),
    ),
    count(
      supabase
        .from('whatsapp_messages')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .eq('direction', 'incoming')
        .gte('created_at', counted.from)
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

/** Zapis zużycia tokenów z funkcji AI (poza MiSKą). Nigdy nie przerywa głównej operacji. */
export async function recordAiTokens(entry: {
  companyId: string | null | undefined
  userId?: string | null
  source: string
  model?: string | null
  usage?: { inputTokens?: number | null; outputTokens?: number | null } | null
}) {
  // bez firmy (tłumaczenia, ankiety, rejestracja) zapis z company_id null = koszt platformy
  if (!entry.usage) return
  const input = Number(entry.usage.inputTokens ?? 0)
  const output = Number(entry.usage.outputTokens ?? 0)
  if (!input && !output) return
  const row: Record<string, unknown> = {
    company_id: entry.companyId,
    user_id: entry.userId ?? null,
    source: entry.source,
    model: entry.model ?? null,
    input_tokens: input,
    output_tokens: output,
  }
  // Koszt w USD wg cennika modeli (strona „Koszt MiSK”); model spoza cennika = brak kwoty
  const usd = costUsd(pricedModel(entry.model, entry.source), input, output)
  try {
    const sb = createServiceRoleClient()
    const { error } = await sb
      .from('ai_token_usage')
      .insert(usd === null ? row : { ...row, cost_usd: Math.round(usd * 1_000_000) / 1_000_000 })
    // Baza bez kolumny cost_usd (przed migracją 338) – zapis samych tokenów
    if (error && usd !== null) await sb.from('ai_token_usage').insert(row)
  } catch (e) {
    console.error('[ai-usage] nie zapisano zużycia tokenów', e)
  }
}
