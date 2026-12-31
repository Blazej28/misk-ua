import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { allRows } from '@/lib/supabase/fetch-all'
import { defaultBookingDate, isMonth } from '@/lib/ksef/booking-month'
import { isPit, loadCarContext, loadCarVehicles } from '@/lib/vehicles/car-context'
import { toFuelInvoice, type FuelInvoice, type FuelSourceRow } from '@/lib/vehicles/fuel-month'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const COLUMNS =
  'id, invoice_number, seller_name, issue_date, acquisition_date, net_amount, vat_amount, net_pln, vat_pln, currency, vehicle_id, xml_content, booking_type, booking_date, kpir_category, vat_deduction, gl_account, car_split, lease_id, review_status, own_check, description_status'

type Row = FuelSourceRow & { acquisition_date: string | null; review_status: string | null; own_check: string | null }

const shift = (iso: string, days: number) => {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * GET /api/ksef/inbox/fuel?company_id=…&month=RRRR-MM (okno „Paliwo i koszty aut”) albo &id=… (okno „Zaksięguj fakturę”)
 * Faktury zakupu za paliwo, serwis, opony, parking, leasing i inne koszty aut z podpowiedzią odliczenia VAT wg auta
 * i podziału faktury na auta oraz auta firmy.
 * Niezaksięgowana należy do miesiąca wg reguły „Miesiąc kosztu”, zaksięgowana – wg daty księgowania.
 * Zapis idzie zwykłym PATCH /api/ksef/inbox/[id] (booking + vehicle_id).
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id') ?? ''
  const id = sp.get('id')
  const month = sp.get('month')
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { permission: 'documents' }))) return apiError(403, 'forbidden')
  if (!id && !isMonth(month)) return NextResponse.json({ error: 'Zły miesiąc' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const from = `${month}-01`
  const [vehicles, { data: company }, { data, error }] = await Promise.all([
    loadCarVehicles(companyId),
    supabase.from('companies').select('purchase_month_rule, vat_payer, tax_form').eq('id', companyId).maybeSingle(),
    // Zapas dni: data otrzymania albo księgowania może być w innym miesiącu niż data wystawienia
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(COLUMNS)
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        .is('private_status', null)
        .is('not_mine_at', null)
        .match(id ? { id } : {})
        .gte('issue_date', id ? '1900-01-01' : shift(from, -95))
        .lte('issue_date', id ? '2999-12-31' : shift(from, 71))
        .order('issue_date')
        .order('id'),
    ),
  ])
  if (error) return NextResponse.json({ error: safeErrorText(error.message) }, { status: 400 })
  const rows = (data ?? []) as unknown as Row[]
  const rule = (company as { purchase_month_rule?: string | null } | null)?.purchase_month_rule
  const bookDate = (r: Row) =>
    (r.booking_type === 'cost' ? r.booking_date : null) ?? defaultBookingDate(rule, r.issue_date, r.acquisition_date)

  const m = id ? (rows[0] ? (bookDate(rows[0]) ?? '').slice(0, 7) : '') : (month as string)
  if (vehicles.length && isMonth(m)) {
    const next = shift(`${m}-01`, 32).slice(0, 7)
    const { data: trips } = await allRows(
      supabase
        .from('vehicle_trips')
        .select('id, vehicle_id')
        .eq('company_id', companyId)
        .gte('trip_date', `${m}-01`)
        .lt('trip_date', `${next}-01`)
        .order('id'),
    )
    const count = new Map<string, number>()
    for (const t of (trips ?? []) as { vehicle_id: string }[])
      count.set(t.vehicle_id, (count.get(t.vehicle_id) ?? 0) + 1)
    for (const v of vehicles) v.trips = count.get(v.id) ?? 0
  }

  const listed = rows.filter(
    r =>
      id ||
      (r.review_status !== 'rejected' &&
        r.review_status !== 'hidden' &&
        r.own_check !== 'ask' &&
        r.booking_type !== 'revenue' &&
        bookDate(r)?.slice(0, 7) === m),
  )
  const dates = listed.map(r => r.issue_date).filter((d): d is string => !!d)
  const taxForm = (company as { tax_form?: string | null } | null)?.tax_form
  const ctx = dates.length
    ? await loadCarContext(
        companyId,
        dates.reduce((a, b) => (a < b ? a : b)),
        dates.reduce((a, b) => (a > b ? a : b)),
        taxForm,
      )
    : { pit: isPit(taxForm) }
  const invoices = listed.map(r => toFuelInvoice(r, vehicles, ctx)).filter((x): x is FuelInvoice => !!x)
  return NextResponse.json({
    month: m,
    vat_payer: (company as { vat_payer?: boolean | null } | null)?.vat_payer !== false,
    pit: !!ctx.pit,
    vehicles,
    invoices,
  })
}
