import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { accountingScope } from '@/lib/tax-forms'
import { DEFAULT_CHART } from '@/lib/gl/chart'
import { bookingAccountOptions, type BookingAccount } from '@/lib/gl/booking-accounts'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox/booking-accounts?company_id=…
 * Do okna „Zaksięguj fakturę”: czy firma prowadzi pełną księgowość (księgi rachunkowe) i konta do wyboru
 * (koszty – zespół 4 i konta zakupu, przychody – zespół 7) z planu kont firmy, a gdy planu kont jeszcze nie ma –
 * ze wzorcowego planu kont.
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const companyId = request.nextUrl.searchParams.get('company_id') ?? ''
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { permission: 'documents' }))) return apiError(403, 'forbidden')
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase
    .from('companies')
    .select('legal_form, tax_form, accounting_records, vat_payer')
    .eq('id', companyId)
    .maybeSingle()
  const scope = accountingScope(company)
  // Gdy forma firmy nie jest znana, zostaje okno z KPiR (jak dotąd)
  const pelna = scope.known && scope.pelna
  if (!pelna) return NextResponse.json({ pelna: false, cost: [], revenue: [], chart: 'none' })
  const { data: rows, error } = await allRows(
    supabase.from('gl_accounts').select('number, name').eq('company_id', companyId).eq('is_active', true),
  )
  const own = !error && (rows ?? []).length > 0
  const accounts: BookingAccount[] = own
    ? (rows as BookingAccount[])
    : DEFAULT_CHART.map(a => ({ number: a.number, name: a.name }))
  return NextResponse.json({
    pelna: true,
    chart: own ? 'company' : 'default',
    cost: bookingAccountOptions(accounts, 'cost'),
    revenue: bookingAccountOptions(accounts, 'revenue'),
  })
}
