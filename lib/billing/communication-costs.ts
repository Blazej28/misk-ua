import { getBillingSettings } from '@/lib/comm-billing/server'
import { usdRate } from '@/lib/si-msk/cost-report'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { countedPeriod, periodOf, previousMonth } from '@/lib/billing/usage'
import { buildCommunicationCosts, type CommunicationCosts, type UsageRow } from '@/lib/billing/communication-costs-core'

const PAGE = 1000

async function usageRows(from: string, to: string): Promise<UsageRow[]> {
  const db = createServiceRoleClient()
  const out: UsageRow[] = []
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await db
      .rpc('communication_usage', { p_from: from, p_to: to })
      .order('company_id')
      .order('person')
      .order('kind')
      .order('model')
      .order('currency')
      .range(at, at + PAGE - 1)
    if (error) throw new Error(error.message)
    const rows = (data ?? []) as Record<keyof UsageRow, unknown>[]
    const n = (v: unknown) => Number(v ?? 0)
    const s = (v: unknown) => (v == null ? null : String(v))
    for (const r of rows)
      out.push({
        company_id: s(r.company_id),
        person: s(r.person),
        person_name: s(r.person_name),
        kind: String(r.kind),
        model: s(r.model),
        quantity: n(r.quantity),
        usd: n(r.usd),
        tokens_in: n(r.tokens_in),
        tokens_out: n(r.tokens_out),
        cache_read: n(r.cache_read),
        cache_write: n(r.cache_write),
        amount: n(r.amount),
        currency: s(r.currency),
      })
    if (rows.length < PAGE) return out
  }
}

/** Koszty komunikacji w miesiącu i rodzaje z poprzedniego miesiąca do porównania. */
export async function communicationCosts(month: string): Promise<CommunicationCosts> {
  const p = periodOf(month)
  const prev = periodOf(previousMonth(p.from))
  const [rows, previous, rate, settings] = await Promise.all([
    usageRows(countedPeriod(p).from, p.to),
    usageRows(countedPeriod(prev).from, prev.to),
    usdRate(p.to),
    getBillingSettings(),
  ])
  const ids = [...new Set(rows.map(r => r.company_id).filter((v): v is string => !!v))]
  const companyNames = new Map<string, string>()
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await createServiceRoleClient()
      .from('companies')
      .select('id, name')
      .in('id', ids.slice(i, i + 200))
    if (error) throw new Error(error.message)
    for (const c of data ?? []) companyNames.set(String(c.id), String(c.name))
  }
  return buildCommunicationCosts({ month, rows, previous, usdPln: rate.usd_pln, fx: settings.fx, companyNames })
}
