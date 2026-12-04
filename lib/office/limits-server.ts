import { createServiceRoleClient } from '@/lib/supabase/server'
import { limitChecks, type LimitCheck } from '@/lib/office/limits'

export interface CompanyLimits {
  company_id: string
  name: string
  nip: string | null
  revenue: number
  checks: LimitCheck[]
}

/** Sprzedaż netto od 1 stycznia i limity roczne firm (RPC office_year_revenue, skrypt 158). */
export async function companiesLimits(ids: string[], year: number, today: string): Promise<{ ready: boolean; rows: CompanyLimits[] }> {
  if (!ids.length) return { ready: true, rows: [] }
  const supabase = createServiceRoleClient()
  const to = today.slice(0, 4) === String(year) ? today : `${year}-12-31`
  const [companies, revenue] = await Promise.all([
    supabase.from('companies').select('id, name, nip, legal_form, tax_form, accounting_records, vat_payer').in('id', ids),
    supabase.rpc('office_year_revenue', { company_ids: ids, d_from: `${year}-01-01`, d_to: to }),
  ])
  if (companies.error) throw new Error(companies.error.message)
  if (revenue.error) {
    if (/office_year_revenue|function/i.test(revenue.error.message)) return { ready: false, rows: [] }
    throw new Error(revenue.error.message)
  }
  const rev = new Map(((revenue.data ?? []) as { company_id: string; sales_net: number; cash_net: number }[]).map(r => [r.company_id, Number(r.sales_net || 0) + Number(r.cash_net || 0)]))
  const rows = (companies.data ?? []).map(c => {
    const value = Math.round((rev.get(c.id) ?? 0) * 100) / 100
    return { company_id: c.id as string, name: c.name as string, nip: (c.nip as string | null) ?? null, revenue: value, checks: limitChecks(c, value, year, to) }
  })
  return { ready: true, rows }
}
