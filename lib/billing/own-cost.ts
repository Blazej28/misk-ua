import { gateway } from 'ai'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { companyFootprint } from '@/lib/billing/company-footprint'
import { billingCompany } from '@/lib/billing/seller'
import { periodOf } from '@/lib/billing/usage'
import { costUsd } from '@/lib/si-msk/pricing'
import { type MetaWhatsAppSync, syncMetaWhatsApp } from '@/lib/whatsapp/meta-costs'
import {
  cleanOwnCostSettings,
  computeOwnCost,
  focusDaily,
  OWN_COST_SETTING,
  parseFocusRecords,
  type InfraRow,
  type OwnCostCompanyInput,
  type OwnCostResult,
  type OwnCostSettings,
} from '@/lib/billing/own-cost-core'

/**
 * Koszt własny MiSK – część serwerowa: ustawienia, pobieranie kosztów z serwisów (Vercel, AI Gateway)
 * do infra_costs_daily i raport miesiąca (zakładka „Koszt MiSK” w firmie Goldfish i /nimda/koszt-wlasny).
 *
 * Zmienne środowiskowe:
 * - VERCEL_BILLING_TOKEN – token Vercel z dostępem do rozliczeń zespołu (bez niego Vercel się nie pobiera),
 * - VERCEL_BILLING_TEAM_ID – zespół (domyślnie VERCEL_TEAM_ID, a bez niego zespół RAMA),
 * - OWN_COST_VERCEL_PROJECTS – nazwy projektów MiSK po przecinku; inne projekty zespołu są pomijane.
 * AI Gateway: raport wydatków bramki (getSpendReport) – działa z tym samym kluczem co MiSKa.
 */

const db = () => createServiceRoleClient()
const missing = (m: string) => /does not exist|Could not find the (table|function|column)|schema cache/i.test(m)

export async function getOwnCostSettings(): Promise<OwnCostSettings> {
  const { data } = await db().from('system_settings').select('value').eq('key', OWN_COST_SETTING).maybeSingle()
  return cleanOwnCostSettings(data?.value ?? null)
}

export async function saveOwnCostSettings(raw: unknown): Promise<OwnCostSettings> {
  const s = cleanOwnCostSettings(raw)
  const { error } = await db()
    .from('system_settings')
    .upsert(
      { key: OWN_COST_SETTING, value: JSON.stringify(s), updated_at: new Date().toISOString() },
      {
        onConflict: 'key',
      },
    )
  if (error) throw new Error(error.message)
  ownCompanyCache = null
  return s
}

let ownCompanyCache: { id: string | null; at: number } | null = null

/** Firma, w której widać zakładkę „Koszt MiSK” (wg NIP z ustawień, domyślnie THE GOLDFISH). */
export async function ownCostCompanyId(): Promise<string | null> {
  if (ownCompanyCache && Date.now() - ownCompanyCache.at < 5 * 60_000) return ownCompanyCache.id
  const s = await getOwnCostSettings()
  const { data } = await db()
    .from('companies')
    .select('id')
    .eq('nip', s.company_nip)
    .is('deleted_at', null)
    .order('created_at')
    .limit(1)
  const id = (data?.[0]?.id as string | undefined) ?? null
  ownCompanyCache = { id, at: Date.now() }
  return id
}

/** Osoba widzi zakładkę: superadmin albo Właściciel / Administrator firmy z ustawień. */
export async function canSeeOwnCost(companyId: string | null | undefined, role: string | null, isSuperAdmin: boolean) {
  if (!companyId) return false
  const own = await ownCostCompanyId()
  if (own !== companyId) return false
  return isSuperAdmin || role === 'company_owner' || role === 'company_admin'
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

export interface SyncResult {
  vercel: { days: number; rows: number; error?: string; skipped?: string }
  ai_gateway: { days: number; rows: number; error?: string }
  meta_whatsapp: MetaWhatsAppSync
}

async function replaceDay(provider: string, day: string, rows: InfraRow[]) {
  const sb = db()
  const del = await sb.from('infra_costs_daily').delete().eq('provider', provider).eq('day', day)
  if (del.error) throw new Error(del.error.message)
  if (!rows.length) return
  const { error } = await sb.from('infra_costs_daily').insert(
    rows.map(r => ({
      day: r.day,
      provider: r.provider,
      service: r.service,
      kind: r.kind,
      amount_usd: Math.round(r.amount_usd * 1_000_000) / 1_000_000,
      updated_at: new Date().toISOString(),
    })),
  )
  if (error) throw new Error(error.message)
}

/** Koszty Vercel dzień po dniu z API rozliczeń (FOCUS). Jedno zapytanie na dzień – cały okres przekracza limit odpowiedzi. */
/** Zespół Vercel z rozliczeniami (id zespołu nie jest tajne). */
const DEFAULT_VERCEL_TEAM_ID = 'team_msf6E8sdvPrpl4Bs3DNAz1t5'
const billingTeamId = () => process.env.VERCEL_BILLING_TEAM_ID || process.env.VERCEL_TEAM_ID || DEFAULT_VERCEL_TEAM_ID

async function syncVercel(days: string[], deadline: number): Promise<SyncResult['vercel']> {
  const token = process.env.VERCEL_BILLING_TOKEN
  const team = billingTeamId()
  if (!token || !team)
    return { days: 0, rows: 0, skipped: 'Brak VERCEL_BILLING_TOKEN albo VERCEL_BILLING_TEAM_ID w Vercelu' }
  const projects = (process.env.OWN_COST_VERCEL_PROJECTS ?? '').split(',').filter(Boolean)
  let done = 0
  let rows = 0
  for (const day of days) {
    if (Date.now() > deadline) break
    const from = `${day}T00:00:00.000Z`
    const to = `${isoDay(new Date(Date.parse(from) + 86_400_000))}T00:00:00.000Z`
    const url = `https://api.vercel.com/v1/billing/charges?teamId=${encodeURIComponent(team)}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) return { days: done, rows, error: `Vercel ${res.status}` }
    // Okres rozliczeniowy Vercel zaczyna się o 8:00 UTC – rekord może mieć datę dnia poprzedniego; zapisujemy pod dniem zapytania
    const daily = focusDaily(parseFocusRecords(await res.text()), projects)
    const merged = new Map<string, InfraRow>()
    for (const r of daily) {
      const o = merged.get(r.service) ?? { ...r, day, amount_usd: 0 }
      o.amount_usd += r.amount_usd
      merged.set(r.service, o)
    }
    await replaceDay('vercel', day, [...merged.values()])
    rows += merged.size
    done++
  }
  return { days: done, rows }
}

/** Wydatki AI Gateway wg modelu, dzień po dniu (raport wydatków bramki). */
async function syncAiGateway(days: string[], deadline: number): Promise<SyncResult['ai_gateway']> {
  let done = 0
  let rows = 0
  for (const day of days) {
    if (Date.now() > deadline) break
    try {
      const rep = await gateway.getSpendReport({ startDate: day, endDate: day, groupBy: 'model' })
      const list: InfraRow[] = (rep.results ?? [])
        .filter(r => Number(r.totalCost) > 0)
        .map(r => ({
          day,
          provider: 'ai_gateway',
          service: r.model || 'inny',
          kind: 'run' as const,
          amount_usd: Number(r.totalCost) || 0,
        }))
      await replaceDay('ai_gateway', day, list)
      rows += list.length
      done++
    } catch (e) {
      return { days: done, rows, error: (e as Error).message.slice(0, 200) }
    }
  }
  return { days: done, rows }
}

/** Pobiera koszty ostatnich `days` dni (dziś włącznie) z Vercel i AI Gateway do infra_costs_daily. */
export async function syncInfraCosts(days = 3, deadline = Date.now() + 50_000): Promise<SyncResult> {
  const n = Math.min(62, Math.max(1, Math.round(days)))
  const list: string[] = []
  for (let i = 0; i < n; i++) list.push(isoDay(new Date(Date.now() - i * 86_400_000)))
  const half = Date.now() + (deadline - Date.now()) / 2
  const fail = (e: unknown) => ({ days: 0, rows: 0, error: (e as Error).message.slice(0, 200) })
  const [vercel, ai_gateway, meta_whatsapp] = await Promise.all([
    syncVercel(list, half).catch(fail),
    syncAiGateway(list, deadline).catch(fail),
    syncMetaWhatsApp(list).catch(fail),
  ])
  return { vercel, ai_gateway, meta_whatsapp }
}

async function fetchAll<T>(
  page: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const out: T[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await page(offset, offset + 999)
    if (error) {
      if (missing(error.message)) return null
      throw new Error(error.message)
    }
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

type MiskaRow = {
  company_id: string
  model: string | null
  input_tokens: number | null
  output_tokens: number | null
  cache_read_tokens?: number | null
  cache_write_tokens?: number | null
  cost_usd?: number | null
}

/** Koszt AI per firma w USD: zapisana kwota z AI Gateway, a gdy jej brak – wyliczenie z tokenów wg cennika. */
async function aiByCompany(month: string) {
  const p = periodOf(month)
  const sb = db()
  const miska =
    (await fetchAll<MiskaRow>((a, b) =>
      sb
        .from('ai_assistant_usage')
        .select('company_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd')
        .gte('created_at', p.from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    )) ??
    // baza przed migracją 338 (bez cost_usd)
    (await fetchAll<MiskaRow>((a, b) =>
      sb
        .from('ai_assistant_usage')
        .select('company_id, model, input_tokens, output_tokens')
        .gte('created_at', p.from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    )) ??
    []
  const other =
    (await fetchAll<MiskaRow>((a, b) =>
      sb
        .from('ai_token_usage')
        .select('company_id, model, input_tokens, output_tokens, cost_usd')
        .gte('created_at', p.from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    )) ?? []
  const out = new Map<string, { usd: number; questions: number }>()
  const add = (r: MiskaRow, question: boolean) => {
    if (!r.company_id) return
    const o = out.get(r.company_id) ?? { usd: 0, questions: 0 }
    const paid = r.cost_usd === null || r.cost_usd === undefined ? null : Number(r.cost_usd)
    const usd =
      paid ??
      costUsd(r.model, Number(r.input_tokens ?? 0), Number(r.output_tokens ?? 0), {
        read: r.cache_read_tokens,
        write: r.cache_write_tokens,
      }) ??
      0
    o.usd += usd
    if (question) o.questions++
    out.set(r.company_id, o)
  }
  for (const r of miska) add(r, true)
  for (const r of other) add(r, false)
  return out
}

/** Przychód: faktury MiSK (wystawca z /nimda/rozliczenia) dla firm w miesiącu, netto, wg NIP nabywcy. */
async function revenueByNip(month: string) {
  const seller = await billingCompany()
  const out = new Map<string, number>()
  if (!seller) return out
  const p = periodOf(month)
  const rows =
    (await fetchAll<{
      buyer_nip: string | null
      net_total: number | null
      status: string | null
      currency: string | null
    }>((a, b) =>
      db()
        .from('sales_invoices')
        .select('buyer_nip, net_total, status, currency')
        .eq('company_id', seller.id)
        .neq('status', 'draft')
        .gte('issue_date', p.from.slice(0, 10))
        .lt('issue_date', p.to.slice(0, 10))
        .order('issue_date')
        .order('id')
        .range(a, b),
    )) ?? []
  for (const r of rows) {
    if (!r.buyer_nip || /cancel|anul/i.test(r.status ?? '') || (r.currency && r.currency !== 'UAH')) continue
    const nip = r.buyer_nip.replace(/\D/g, '')
    out.set(nip, (out.get(nip) ?? 0) + Number(r.net_total ?? 0))
  }
  return out
}

async function infraForMonth(month: string): Promise<InfraRow[] | null> {
  const p = periodOf(month)
  const rows = await fetchAll<InfraRow>((a, b) =>
    db()
      .from('infra_costs_daily')
      .select('day, provider, service, kind, amount_usd')
      .gte('day', p.from.slice(0, 10))
      .lt('day', p.to.slice(0, 10))
      .order('day')
      .order('provider')
      .order('service')
      .range(a, b),
  )
  return rows ? rows.map(r => ({ ...r, amount_usd: Number(r.amount_usd) })) : null
}

export interface OwnCostReport extends OwnCostResult {
  month: string
  rate_source: 'nbp' | 'fallback'
  settings: OwnCostSettings
  /** false = migracja 338 jeszcze nie weszła */
  table_ready: boolean
  vercel_configured: boolean
  last_sync: string | null
}

export async function ownCostReport(month: string): Promise<OwnCostReport> {
  const [settings, foot, ai, revenue, infra, last] = await Promise.all([
    getOwnCostSettings(),
    companyFootprint(month),
    aiByCompany(month),
    revenueByNip(month),
    infraForMonth(month),
    db()
      .from('infra_costs_daily')
      .select('updated_at')
      .order('updated_at', { ascending: false })
      .limit(1)
      .then(r => (r.error ? null : ((r.data?.[0]?.updated_at as string | undefined) ?? null))),
  ])
  const companies: OwnCostCompanyInput[] = foot.rows.map(r => {
    const a = ai.get(r.company.id)
    const nip = (r.company.nip ?? '').replace(/\D/g, '')
    return {
      id: r.company.id,
      name: r.company.name,
      nip: r.company.nip,
      is_demo: r.company.is_demo,
      ai_usd: a?.usd ?? 0,
      miska_questions: a?.questions ?? r.ai.questions,
      messages_pln: r.messages.provider_cost,
      messages_count: r.messages.sms + r.messages.whatsapp + r.messages.email,
      documents: r.usage.sales_invoices + r.usage.ksef_invoices + r.usage.cost_invoices,
      storage_bytes: r.files.total_bytes,
      transfer_bytes: r.transfer ? r.transfer.original_bytes + r.transfer.preview_bytes : 0,
      db_bytes: r.db?.bytes ?? 0,
      revenue_pln: nip ? (revenue.get(nip) ?? 0) : 0,
    }
  })
  const res = computeOwnCost({ settings, usd_pln: foot.usd_pln, infra: infra ?? [], companies })
  return {
    ...res,
    month,
    rate_source: foot.rate_source,
    settings,
    table_ready: infra !== null,
    vercel_configured: !!process.env.VERCEL_BILLING_TOKEN,
    last_sync: last,
  }
}
