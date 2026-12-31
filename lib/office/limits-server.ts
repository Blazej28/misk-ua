import { createServiceRoleClient } from '@/lib/supabase/server'
import { chunks, rowsIn } from '@/lib/supabase/fetch-all'
import { limitChecks, type LimitCheck } from '@/lib/office/limits'

export interface CompanyLimits {
  company_id: string
  name: string
  nip: string | null
  revenue: number
  checks: LimitCheck[]
}

type CompanyRow = {
  id: string
  name: string
  nip: string | null
  legal_form: string | null
  tax_form: string | null
  accounting_records: string | null
  vat_payer: boolean | null
  ryczalt_rate: number | null
  limit_settings?: unknown
}
type RevenueRow = {
  company_id: string
  sales_net: number
  cash_net: number
  sales_gross?: number
  cash_gross?: number
  b2c_net?: number
}

const BASE = 'id, name, nip, legal_form, tax_form, accounting_records, vat_payer, ryczalt_rate'

/** Firmy z ustawieniami limitów (gdy kolumny limit_settings jeszcze nie ma – bez nich, skrypt 164). */
async function loadCompanies(ids: string[]): Promise<CompanyRow[]> {
  const supabase = createServiceRoleClient()
  const withSettings = await rowsIn(ids, part =>
    supabase.from('companies').select(`${BASE}, limit_settings`).in('id', part),
  )
  if (!withSettings.error) return (withSettings.data ?? []) as CompanyRow[]
  if (!/limit_settings/.test(withSettings.error.message)) throw new Error(withSettings.error.message)
  const plain = await rowsIn(ids, part => supabase.from('companies').select(BASE).in('id', part))
  if (plain.error) throw new Error(plain.error.message)
  return (plain.data ?? []) as CompanyRow[]
}

/** Sprzedaż od 1 stycznia i limity roczne firm (RPC office_year_revenue, skrypty 158 i 164). */
export async function companiesLimits(
  ids: string[],
  year: number,
  today: string,
): Promise<{ ready: boolean; rows: CompanyLimits[] }> {
  if (!ids.length) return { ready: true, rows: [] }
  const supabase = createServiceRoleClient()
  const to = today.slice(0, 4) === String(year) ? today : `${year}-12-31`
  const [companies, revenue] = await Promise.all([
    loadCompanies(ids),
    // Funkcja oddaje wiersz na firmę, a baza najwyżej 1000 wierszy naraz
    Promise.all(
      chunks(ids, 500).map(part =>
        supabase.rpc('office_year_revenue', { company_ids: part, d_from: `${year}-01-01`, d_to: to }),
      ),
    ).then(rs => ({ data: rs.flatMap(r => r.data ?? []), error: rs.find(r => r.error)?.error ?? null })),
  ])
  if (revenue.error) {
    if (/office_year_revenue|function/i.test(revenue.error.message)) return { ready: false, rows: [] }
    throw new Error(revenue.error.message)
  }
  const rev = new Map(((revenue.data ?? []) as RevenueRow[]).map(r => [r.company_id, r]))
  const n = (v: unknown) => Math.round(Number(v || 0) * 100) / 100
  const rows = companies.map(c => {
    const r = rev.get(c.id)
    const cash = n(r?.cash_net)
    const net = n(Number(r?.sales_net || 0) + cash)
    // Starsza wersja funkcji (bez brutto) – brutto = netto
    const gross = r?.sales_gross != null ? n(Number(r.sales_gross || 0) + Number(r.cash_gross ?? r.cash_net ?? 0)) : net
    const checks = limitChecks(
      c as Parameters<typeof limitChecks>[0],
      { net, gross, b2c: n(r?.b2c_net), cash },
      year,
      to,
    )
    return { company_id: c.id, name: c.name, nip: c.nip ?? null, revenue: net, checks }
  })
  return { ready: true, rows }
}
