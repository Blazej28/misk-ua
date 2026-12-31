import { isMissingTable } from '@/lib/db-missing'
import { saleOrIssueFilter } from '@/lib/invoicing/sale-period'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'

/** Data przychodu ustawiona przez księgową w Księgach; `key` to `sale:<id>` albo `ksefs:<id>`. */
export interface ManualRevenueDate {
  key: string
  date: string
}

export async function manualRevenueDates(companyId: string): Promise<ManualRevenueDate[]> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('kpir_overrides')
      .select('source_key, ryczalt_revenue_date')
      .eq('company_id', companyId)
      .not('ryczalt_revenue_date', 'is', null),
    { key: 'source_key' },
  )
  if (error) {
    if (isMissingTable(error)) return []
    throw new Error(error.message)
  }
  return (data ?? []).map(o => ({ key: String(o.source_key), date: String(o.ryczalt_revenue_date).slice(0, 10) }))
}

/**
 * Filtr PostgREST (`.or(...)`): faktury, które mogą być przychodem okresu [from, to]. Oprócz sprzedanych
 * i wystawionych w okresie także korekty wystawione później, które naprawiają błąd faktury z tego okresu,
 * i korekty przeniesione do niego ręcznie. Dzień przychodu ustala potem `revenueDay`.
 */
export function revenueWindow(
  source: 'sale' | 'ksefs',
  manual: ManualRevenueDate[],
  o: { from: string; to: string; issueFrom?: string; issueTo?: string; saleDate?: boolean },
): string {
  const parts = [saleOrIssueFilter(o.from, o.to, o.saleDate)]
  if (o.issueFrom && o.issueTo) parts.push(`and(issue_date.gte.${o.issueFrom},issue_date.lte.${o.issueTo})`)
  if (source === 'sale') parts.push(`and(corrected_issue_date.gte.${o.from},corrected_issue_date.lte.${o.to})`)
  const ids = manual.flatMap(x =>
    x.key.startsWith(`${source}:`) && x.date >= o.from && x.date <= o.to ? [x.key.slice(source.length + 1)] : [],
  )
  if (ids.length) parts.push(`id.in.(${ids.join(',')})`)
  return parts.join(',')
}
