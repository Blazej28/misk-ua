import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { checkRecords } from '@/lib/office/records-check'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

type RevenueRow = { company_id: string; sales_net: number; cash_net: number }

/**
 * GET /api/companies/[id]/records-check[?legal_form&tax_form&accounting_records]
 * „Sprawdź formę ewidencji”: KPiR / księgi rachunkowe / ewidencja przychodów wg formy prawnej i przychodów
 * (poprzedni i bieżący rok, RPC office_year_revenue). Parametry pozwalają sprawdzić niezapisane zmiany z formularza.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const { id } = await params
  if (!(await canAccessCompany(user, id))) return apiError(403, 'forbidden')
  const supabase = createServiceRoleClient()
  const { data: company, error } = await supabase
    .from('companies')
    .select('legal_form, tax_form, accounting_records')
    .eq('id', id)
    .maybeSingle()
  if (error || !company) return NextResponse.json({ error: 'Такої компанії немає' }, { status: 404 })
  const sp = request.nextUrl.searchParams
  const form = {
    legal_form: sp.has('legal_form') ? sp.get('legal_form') || null : company.legal_form,
    tax_form: sp.has('tax_form') ? sp.get('tax_form') || null : company.tax_form,
    accounting_records: sp.has('accounting_records')
      ? sp.get('accounting_records') || null
      : company.accounting_records,
  }
  const today = todayInCountry()
  const year = Number(today.slice(0, 4))
  const sum = async (from: string, to: string) => {
    const r = await supabase.rpc('office_year_revenue', { company_ids: [id], d_from: from, d_to: to })
    if (r.error) return null
    const row = ((r.data ?? []) as RevenueRow[])[0]
    return Math.round((Number(row?.sales_net || 0) + Number(row?.cash_net || 0)) * 100) / 100
  }
  const [prevYear, current] = await Promise.all([
    sum(`${year - 1}-01-01`, `${year - 1}-12-31`),
    sum(`${year}-01-01`, today),
  ])
  const check = checkRecords(form)
  return NextResponse.json({ year, revenueReady: prevYear != null, prevYear, current, ...check })
}
