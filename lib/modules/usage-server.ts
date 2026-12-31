import { createServiceRoleClient } from '@/lib/supabase/server'
import { periodOf } from '@/lib/billing/usage'
import { ownCostReport } from '@/lib/billing/own-cost'
import { costUsd } from '@/lib/si-msk/pricing'
import { buildModuleUsage, type ActivityInput, type AiInput, type ModuleUsageResult } from '@/lib/modules/usage-core'

/** Użycie modułów w miesiącu – część serwerowa (tylko superadmin, /api/nimda/moduly-uzycie). */

const missing = (m: string) => /does not exist|Could not find the (table|function|column)|schema cache/i.test(m)

/** Wszystkie wiersze po 1000; null, gdy tabeli albo kolumny jeszcze nie ma. */
async function fetchAll<T>(
  page: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[] | null> {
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

type AiRow = {
  company_id: string | null
  source?: string | null
  model: string | null
  input_tokens: number | null
  output_tokens: number | null
  cache_read_tokens?: number | null
  cache_write_tokens?: number | null
  cost_usd?: number | null
}

export interface ModuleUsageReport extends ModuleUsageResult {
  month: string
  usd_pln: number
  activity_available: boolean
}

export async function moduleUsageReport(month: string): Promise<ModuleUsageReport> {
  const sb = createServiceRoleClient()
  const p = periodOf(month)
  const [companies, activity, miska, other, own] = await Promise.all([
    fetchAll<{ id: string; is_demo: boolean | null; disabled_modules: string[] | null }>((a, b) =>
      sb.from('companies').select('id, is_demo, disabled_modules').is('deleted_at', null).order('id').range(a, b),
    ),
    fetchAll<ActivityInput>((a, b) =>
      sb
        .from('user_activity_daily')
        .select('user_id, company_id, path, tab, visits, seconds')
        .gte('day', p.from)
        .lt('day', p.to)
        .order('id')
        .range(a, b),
    ),
    fetchAll<AiRow>((a, b) =>
      sb
        .from('ai_assistant_usage')
        .select('company_id, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd')
        .gte('created_at', p.from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    ).then(
      async r =>
        r ??
        (await fetchAll<AiRow>((a, b) =>
          sb
            .from('ai_assistant_usage')
            .select('company_id, model, input_tokens, output_tokens')
            .gte('created_at', p.from)
            .lt('created_at', p.to)
            .order('created_at')
            .order('id')
            .range(a, b),
        )),
    ),
    fetchAll<AiRow>((a, b) =>
      sb
        .from('ai_token_usage')
        .select('company_id, source, model, input_tokens, output_tokens, cost_usd')
        .gte('created_at', p.from)
        .lt('created_at', p.to)
        .order('created_at')
        .order('id')
        .range(a, b),
    ),
    ownCostReport(month),
  ])
  const usdPln = own.usd_pln
  const toAi = (r: AiRow, source: string | null): AiInput => {
    const input = Number(r.input_tokens ?? 0)
    const output = Number(r.output_tokens ?? 0)
    const paid = r.cost_usd === null || r.cost_usd === undefined ? null : Number(r.cost_usd)
    const usd = paid ?? costUsd(r.model, input, output, { read: r.cache_read_tokens, write: r.cache_write_tokens }) ?? 0
    return { company_id: r.company_id, source, tokens: input + output, pln: usd * usdPln }
  }
  const res = buildModuleUsage({
    companies: (companies ?? []).map(c => ({
      id: c.id,
      is_demo: !!c.is_demo,
      disabled_modules: c.disabled_modules ?? [],
    })),
    activity: (activity ?? []).map(r => ({
      ...r,
      tab: r.tab ?? '',
      visits: Number(r.visits ?? 0),
      seconds: Number(r.seconds ?? 0),
    })),
    ai: [...(miska ?? []).map(r => toAi(r, null)), ...(other ?? []).map(r => toAi(r, r.source ?? ''))],
    pool_pln: own.totals.pool_pln,
  })
  return { ...res, month, usd_pln: usdPln, activity_available: activity !== null }
}
