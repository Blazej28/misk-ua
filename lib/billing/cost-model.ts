import type { UsagePricing } from '@/lib/billing/usage'
import { fullGbMonthUsd } from '@/lib/billing/unit-costs'
import { round2 } from '@/lib/utils'

/**
 * Kalkulator cennika zużycia: z miesięcznych kosztów aplikacji (serwer, AI, archiwum faktur,
 * praca właściciela) wylicza cenę netto każdej jednostki zużycia.
 *
 * Podstawa = koszty stałe miesiąca / suma „jednostek ważonych” (ilość × mnożnik pozycji).
 * Cena pozycji = (podstawa × mnożnik + koszt bezpośredni pozycji) × marża.
 * Koszty bezpośrednie: tokeny AI (cena za 1000 tokenów) i archiwum 5 lat (na każdą fakturę).
 */

export const COST_ITEMS = ['sales_invoice', 'cost_invoice', 'whatsapp_in', 'whatsapp_out', 'ai_1k_tokens'] as const
export type CostItem = (typeof COST_ITEMS)[number]

export const COST_ITEM_LABEL: Record<CostItem, string> = {
  sales_invoice: 'Faktura sprzedaży',
  cost_invoice: 'Faktura kosztowa',
  whatsapp_in: 'WhatsApp odebrana',
  whatsapp_out: 'WhatsApp wysłana',
  ai_1k_tokens: '1000 tokenów AI',
}

export const PRICE_FIELD: Record<CostItem, keyof UsagePricing> = {
  sales_invoice: 'sales_invoice_price',
  cost_invoice: 'cost_invoice_price',
  whatsapp_in: 'whatsapp_in_price',
  whatsapp_out: 'whatsapp_out_price',
  ai_1k_tokens: 'ai_1k_tokens_price',
}

export interface CostModel {
  usd_pln: number // kurs USD → PLN
  vercel_usd: number // Vercel: licencje + działanie aplikacji, USD / mies.
  vercel_build_usd: number // Vercel: budowanie i wdrożenia zmian, USD / mies.
  supabase_usd: number // Supabase (baza, kopie zapasowe), USD / mies.
  ai_untracked_usd: number // AI poza licznikiem firm (tłumaczenia, wyciągi PDF, czat na stronie…), USD / mies.
  other_pln: number // inne koszty stałe (domena, WhatsApp, księgowość…), zł / mies.
  work_hours: number // godziny pracy nad aplikacją
  work_rate_pln: number // stawka za godzinę, zł netto
  work_months: number // na ile miesięcy rozłożyć pracę
  subscriptions_pln: number // suma stałych abonamentów firm, zł / mies. (pomniejsza koszty do rozłożenia)
  ai_usd_per_1m: number // średni koszt 1 mln tokenów AI, USD
  invoice_kb: number // ile zajmuje jedna faktura (XML, pozycje, PDF), KB
  storage_usd_gb_month: number // cena 1 GB na miesiąc w jednej kopii (miejsce i pobrania), USD
  archive_years: number // ile lat trzymamy faktury
  backup_factor: number // mnożnik kopii zapasowych (2 = dane + 1 kopia)
  server_copies: number // na ilu serwerach trzymamy dane (zdublowane serwery = 2)
  margin: number // mnożnik marży (1.2 = +20%)
  weights: Record<CostItem, number> // mnożniki pozycji względem podstawy
  wa_out_direct_pln: number // opłata Meta za odpowiedź ponad 1000 w miesiącu i za powiadomienie, zł (marketing 3×)
}

export const DEFAULT_COST_MODEL: CostModel = {
  usd_pln: 4.14,
  vercel_usd: 63,
  vercel_build_usd: 60,
  supabase_usd: 25,
  ai_untracked_usd: 18,
  other_pln: 0,
  work_hours: 150,
  work_rate_pln: 150,
  work_months: 24,
  subscriptions_pln: 0,
  ai_usd_per_1m: 3.8,
  invoice_kb: 50,
  // połowa pełnego kosztu 1 GB z lib/billing/unit-costs.ts, bo niżej liczymy dwie kopie (backup_factor)
  storage_usd_gb_month: Math.round((fullGbMonthUsd() / 2) * 10000) / 10000,
  archive_years: 5,
  backup_factor: 2,
  server_copies: 1,
  margin: 1.2,
  weights: { sales_invoice: 1, cost_invoice: 1, whatsapp_in: 0.2, whatsapp_out: 0.3, ai_1k_tokens: 0.05 },
  wa_out_direct_pln: 0.05,
}

/** Średnie miesięczne ilości (wszystkie firmy). */
export type Volumes = Record<CostItem, number>

export interface PriceRow {
  item: CostItem
  volume: number
  weight: number
  shared: number // udział kosztów stałych (serwer + praca), zł
  ai: number // koszt tokenów AI, zł
  archive: number // archiwum faktury przez N lat z kopiami, zł
  direct_other: number // inne koszty bezpośrednie (np. opłata za wiadomość), zł
  cost: number // koszt jednostki przed marżą, zł
  price: number // cena netto po marży, zł (4 miejsca po przecinku)
}

export interface CostResult {
  server_pln: number
  ai_untracked_pln: number
  work_pln: number
  other_pln: number
  subscriptions_pln: number
  pool_pln: number // koszty stałe do rozłożenia na zużycie
  weighted_units: number
  base_pln: number // podstawa: koszt jednej jednostki ważonej
  rows: PriceRow[]
  revenue_pln: number // przychód z zużycia przy tych ilościach
  monthly_cost_pln: number // koszty miesiąca łącznie (stałe + bezpośrednie)
}

const r4 = (n: number) => Math.round(n * 10000) / 10000

export function computePrices(m: CostModel, v: Volumes): CostResult {
  const server_pln = (m.vercel_usd + m.vercel_build_usd + m.supabase_usd) * m.usd_pln
  const ai_untracked_pln = m.ai_untracked_usd * m.usd_pln
  const work_pln = m.work_months > 0 ? (m.work_hours * m.work_rate_pln) / m.work_months : 0
  const pool_pln = Math.max(0, server_pln + ai_untracked_pln + work_pln + m.other_pln - m.subscriptions_pln)
  const weighted_units = COST_ITEMS.reduce((a, i) => a + Math.max(0, v[i]) * Math.max(0, m.weights[i]), 0)
  const base_pln = weighted_units > 0 ? pool_pln / weighted_units : 0

  // archiwum: KB → GB × cena za GB-miesiąc × liczba miesięcy × kopie
  const archive =
    (m.invoice_kb / (1024 * 1024)) *
    m.storage_usd_gb_month *
    12 *
    m.archive_years *
    m.backup_factor *
    Math.max(1, m.server_copies) *
    m.usd_pln
  const ai = (m.ai_usd_per_1m / 1000) * m.usd_pln

  const rows: PriceRow[] = COST_ITEMS.map(item => {
    const weight = m.weights[item]
    const shared = base_pln * weight
    const rowAi = item === 'ai_1k_tokens' ? ai : 0
    const rowArchive = item === 'sales_invoice' || item === 'cost_invoice' ? archive : 0
    const direct_other = item === 'whatsapp_out' ? m.wa_out_direct_pln : 0
    const cost = shared + rowAi + rowArchive + direct_other
    return {
      item,
      volume: v[item],
      weight,
      shared: r4(shared),
      ai: r4(rowAi),
      archive: r4(rowArchive),
      direct_other: r4(direct_other),
      cost: r4(cost),
      price: r4(cost * m.margin),
    }
  })
  const revenue_pln = rows.reduce((a, r) => a + r.price * r.volume, 0) + m.subscriptions_pln
  const directTotal = rows.reduce((a, r) => a + (r.ai + r.archive + r.direct_other) * r.volume, 0)
  return {
    server_pln: round2(server_pln),
    ai_untracked_pln: round2(ai_untracked_pln),
    work_pln: round2(work_pln),
    other_pln: round2(m.other_pln),
    subscriptions_pln: round2(m.subscriptions_pln),
    pool_pln: round2(pool_pln),
    weighted_units: round2(weighted_units),
    base_pln: r4(base_pln),
    rows,
    revenue_pln: round2(revenue_pln),
    monthly_cost_pln: round2(server_pln + ai_untracked_pln + work_pln + m.other_pln + directTotal),
  }
}

/** Ceny z kalkulatora w formacie cennika zużycia. */
export function toPricing(res: CostResult): Partial<UsagePricing> {
  const out: Partial<UsagePricing> = {}
  for (const r of res.rows) out[PRICE_FIELD[r.item]] = r.price
  return out
}

const num = (raw: unknown, def: number, max = 1_000_000) => {
  const n = typeof raw === 'string' ? Number(raw.replace(',', '.')) : Number(raw)
  if (raw === undefined || raw === null || raw === '' || !Number.isFinite(n)) return def
  return Math.min(max, Math.max(0, n))
}

/** Czyści model z formularza lub bazy; braki uzupełnia wartościami domyślnymi. */
export function cleanCostModel(raw: unknown): CostModel {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const w = (b.weights && typeof b.weights === 'object' ? b.weights : {}) as Record<string, unknown>
  const d = DEFAULT_COST_MODEL
  const out = { ...d, weights: { ...d.weights } }
  for (const k of Object.keys(d) as (keyof CostModel)[]) {
    if (k === 'weights') continue
    ;(out[k] as number) = num(b[k], d[k] as number)
  }
  if (out.margin <= 0) out.margin = d.margin
  if (out.usd_pln <= 0) out.usd_pln = d.usd_pln
  for (const i of COST_ITEMS) out.weights[i] = num(w[i], d.weights[i], 1000)
  return out
}
