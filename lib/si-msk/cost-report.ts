import { createServiceRoleClient } from '@/lib/supabase/server'
import { getNbpRateBefore } from '@/lib/si-msk/nbp-usd'
import { countedPeriod } from '@/lib/billing/usage'
import { costUsd, FALLBACK_USD_PLN, modelKey, modelLabel } from '@/lib/si-msk/pricing'
import { noFormula } from '@/lib/security/csv-safe'

/**
 * Miesięczne zużycie i koszt MiSKi na firmy (dla superadmina, do doliczania klientom).
 * Źródło: ai_assistant_usage – jeden wiersz na każde pytanie do modelu (czat w aplikacji i WhatsApp),
 * z firmą, modelem i tokenami. Tryb superadmina na WhatsAppie („SA …”) nie dotyczy żadnej firmy,
 * więc jest pokazany osobno jako koszt platformy (z logu miska_conversations).
 */

export interface ModelUsage {
  model: string
  label: string
  questions: number
  input_tokens: number
  output_tokens: number
  /** z wejścia: ile odczytano z cache / zapisano do cache (od migracji 337) */
  cache_read_tokens?: number
  cache_write_tokens?: number
  usd: number | null
}

export interface CompanyCost {
  company_id: string
  company_name: string
  questions: number
  whatsapp: number
  app: number
  /** pytania bez zapisanych tokenów (błąd modelu albo przekroczony czas) – bez kosztu */
  no_tokens: number
  input_tokens: number
  output_tokens: number
  models: ModelUsage[]
  usd: number
  pln: number
  /** część tokenów jest z modelu bez ceny w lib/si-msk/pricing.ts */
  unpriced: boolean
}

export interface CostReport {
  month: string
  rate: { usd_pln: number; date: string | null; table: string | null; source: 'nbp' | 'fallback' }
  companies: CompanyCost[]
  platform: { questions: number; input_tokens: number; output_tokens: number; usd: number; pln: number }
  totals: { questions: number; input_tokens: number; output_tokens: number; usd: number; pln: number }
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
export const isMonth = (m: unknown): m is string => typeof m === 'string' && MONTH.test(m)

function bounds(month: string) {
  const [y, m] = month.split('-').map(Number)
  const next = m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`
  return { from: `${month}-01`, to: `${next}-01` }
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d

/** Średni kurs NBP z ostatniego dnia roboczego miesiąca (dla bieżącego miesiąca: z wczoraj). */
export async function usdRate(nextMonthFirst: string): Promise<CostReport['rate']> {
  const today = new Date().toISOString().slice(0, 10)
  try {
    const r = await getNbpRateBefore('USD', nextMonthFirst < today ? nextMonthFirst : today)
    return { usd_pln: r.rate, date: r.date, table: r.table, source: 'nbp' }
  } catch {
    return { usd_pln: FALLBACK_USD_PLN, date: null, table: null, source: 'fallback' }
  }
}

async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
) {
  const out: T[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await page(offset, offset + 999)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return out
}

export async function miskaCostReport(month: string): Promise<CostReport> {
  const supabase = createServiceRoleClient()
  const { from, to } = countedPeriod(bounds(month))

  type Row = {
    company_id: string
    model: string | null
    input_tokens: number | null
    output_tokens: number | null
    cache_read_tokens?: number | null
    cache_write_tokens?: number | null
    channel: string | null
  }
  type SaRow = { model: string | null; input_tokens: number | null; output_tokens: number | null }
  const [rows, saRows, rate] = await Promise.all([
    // kolumny cache od migracji 337; starsza baza – bez nich (koszt jak dawniej, całe wejście po pełnej cenie)
    fetchAll<Row>((a, b) =>
      supabase
        .from('ai_assistant_usage')
        .select('company_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, channel')
        .gte('created_at', from)
        .lt('created_at', to)
        .order('created_at')
        .order('id')
        .range(a, b),
    ).catch(() =>
      fetchAll<Row>((a, b) =>
        supabase
          .from('ai_assistant_usage')
          .select('company_id, model, input_tokens, output_tokens, channel')
          .gte('created_at', from)
          .lt('created_at', to)
          .order('created_at')
          .order('id')
          .range(a, b),
      ),
    ),
    fetchAll<SaRow>((a, b) =>
      supabase
        .from('miska_conversations')
        .select('model, input_tokens, output_tokens')
        .eq('route', 'superadmin')
        .gte('created_at', from)
        .lt('created_at', to)
        .order('created_at')
        .order('id')
        .range(a, b),
    ).catch(() => [] as SaRow[]),
    usdRate(to),
  ])

  const ids = [...new Set(rows.map(r => r.company_id))]
  const names = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase
      .from('companies')
      .select('id, name')
      .in('id', ids.slice(i, i + 200))
    for (const c of data ?? []) names.set(c.id as string, (c.name as string) || (c.id as string))
  }

  const byCompany = new Map<string, CompanyCost & { _models: Map<string, ModelUsage> }>()
  for (const r of rows) {
    let c = byCompany.get(r.company_id)
    if (!c) {
      c = {
        company_id: r.company_id,
        company_name: names.get(r.company_id) ?? r.company_id,
        questions: 0,
        whatsapp: 0,
        app: 0,
        no_tokens: 0,
        input_tokens: 0,
        output_tokens: 0,
        models: [],
        usd: 0,
        pln: 0,
        unpriced: false,
        _models: new Map(),
      }
      byCompany.set(r.company_id, c)
    }
    c.questions++
    if (r.channel === 'whatsapp') c.whatsapp++
    else if (r.channel === 'app') c.app++
    const inp = Number(r.input_tokens ?? 0)
    const out = Number(r.output_tokens ?? 0)
    if (r.input_tokens == null && r.output_tokens == null) c.no_tokens++
    c.input_tokens += inp
    c.output_tokens += out
    const key = modelKey(r.model)
    const m = c._models.get(key) ?? {
      model: key,
      label: modelLabel(r.model),
      questions: 0,
      input_tokens: 0,
      output_tokens: 0,
      usd: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
    }
    m.questions++
    m.input_tokens += inp
    m.output_tokens += out
    m.cache_read_tokens = (m.cache_read_tokens ?? 0) + Number(r.cache_read_tokens ?? 0)
    m.cache_write_tokens = (m.cache_write_tokens ?? 0) + Number(r.cache_write_tokens ?? 0)
    c._models.set(key, m)
  }

  const companies: CompanyCost[] = [...byCompany.values()]
    .map(({ _models, ...c }) => {
      const models = [..._models.values()].map(m => {
        const usd = costUsd(m.model, m.input_tokens, m.output_tokens, {
          read: m.cache_read_tokens,
          write: m.cache_write_tokens,
        })
        return { ...m, usd: usd === null ? null : round(usd, 6) }
      })
      const usd = models.reduce((s, m) => s + (m.usd ?? 0), 0)
      return {
        ...c,
        models,
        usd: round(usd, 6),
        pln: round(usd * rate.usd_pln, 4),
        unpriced: models.some(m => m.usd === null && m.input_tokens + m.output_tokens > 0),
      }
    })
    .sort((a, b) => b.usd - a.usd || b.questions - a.questions)

  const saUsd = saRows.reduce(
    (s, r) => s + (costUsd(r.model, Number(r.input_tokens ?? 0), Number(r.output_tokens ?? 0)) ?? 0),
    0,
  )
  const platform = {
    questions: saRows.length,
    input_tokens: saRows.reduce((s, r) => s + Number(r.input_tokens ?? 0), 0),
    output_tokens: saRows.reduce((s, r) => s + Number(r.output_tokens ?? 0), 0),
    usd: round(saUsd, 6),
    pln: round(saUsd * rate.usd_pln, 4),
  }
  const totUsd = companies.reduce((s, c) => s + c.usd, 0)
  return {
    month,
    rate,
    companies,
    platform,
    totals: {
      questions: companies.reduce((s, c) => s + c.questions, 0),
      input_tokens: companies.reduce((s, c) => s + c.input_tokens, 0),
      output_tokens: companies.reduce((s, c) => s + c.output_tokens, 0),
      usd: round(totUsd, 6),
      pln: round(totUsd * rate.usd_pln, 4),
    },
  }
}

/** CSV dla polskiego Excela: średnik, przecinek dziesiętny, BOM. */
export function costReportCsv(r: CostReport): string {
  const num = (n: number, d: number) => n.toFixed(d).replace('.', ',')
  const esc = (v: string) => `"${noFormula(v).replace(/"/g, '""')}"`
  const head = [
    'Miesiąc',
    'Firma',
    'ID firmy',
    'Pytania',
    'WhatsApp',
    'Czat w aplikacji',
    'Tokeny wejścia',
    'Tokeny wyjścia',
    'Model',
    'Koszt USD',
    'Kurs USD/PLN',
    'Data kursu NBP',
    'Koszt PLN',
  ]
  const lines = r.companies.map(c =>
    [
      r.month,
      esc(c.company_name),
      esc(c.company_id),
      c.questions,
      c.whatsapp,
      c.app,
      c.input_tokens,
      c.output_tokens,
      esc(c.models.map(m => m.label).join(', ') + (c.unpriced ? ' (brak ceny części modeli)' : '')),
      num(c.usd, 4),
      num(r.rate.usd_pln, 4),
      r.rate.date ?? 'kurs zastępczy',
      num(c.pln, 2),
    ].join(';'),
  )
  return '﻿' + [head.join(';'), ...lines].join('\r\n') + '\r\n'
}
