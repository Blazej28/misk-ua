import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser } from '@/lib/session'
import { KPIR_CATEGORIES } from '@/lib/ksef/inbox-types'
import { defaultBookingDate } from '@/lib/ksef/booking-month'
import { resolveVehicleCategory, suggestVehicleBooking } from '@/lib/vehicles/vat'
import { autoCostSplit, loadCarContext, loadCarVehicles } from '@/lib/vehicles/car-context'
import { splitHeader } from '@/lib/vehicles/car-split'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * POST /api/ksef/inbox/book-bulk — zaksięgowanie kilku faktur zakupowych naraz jako koszt
 * (Rejestry VAT i JPK → „Porównanie z JPK” → „Zaksięguj zaznaczone”).
 * Body: { company_id, ids: string[], kpir_category } — ta sama reguła co pojedyncze „Zaksięguj”.
 */
export async function POST(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const body = await request.json().catch(() => ({}))
  const companyId = typeof body.company_id === 'string' ? body.company_id : ''
  const ids: string[] = Array.isArray(body.ids)
    ? body.ids.filter((x: unknown): x is string => typeof x === 'string').slice(0, 500)
    : []
  if (!companyId || !ids.length) return NextResponse.json({ error: 'Brak faktur do zaksięgowania' }, { status: 400 })
  if (!(await canAccessCompany(user, companyId, { permission: 'documents', write: true })))
    return apiError(403, 'forbidden')
  const cat = KPIR_CATEGORIES.find(c => c.key === body.kpir_category)
  if (!cat || cat.type !== 'cost') return NextResponse.json({ error: 'Wybierz kategorię kosztu' }, { status: 400 })

  const supabase = createServiceRoleClient()
  const [vehicles, { data: company }, { data: rows, error }] = await Promise.all([
    loadCarVehicles(companyId),
    supabase.from('companies').select('purchase_month_rule, tax_form').eq('id', companyId).maybeSingle(),
    supabase
      .from('ksef_imported_invoices')
      .select(
        'id, issue_date, acquisition_date, review_status, photo_review_status, vehicle_id, lease_id, net_amount, vat_amount, seller_name, xml_content',
      )
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject2')
      .eq('booking_type', 'none')
      // Prywatne zakupy (do zwrotu firmie) nie idą w koszty
      .is('private_status', null)
      // Zgłoszone „To nie moja faktura” i czekające na odpowiedź „Czy to zakup firmy?” – nie masowo
      .is('not_mine_at', null)
      .or('own_check.is.null,own_check.neq.ask')
      .in('id', ids),
  ])
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 400 })
  const rule = (company as { purchase_month_rule?: string | null } | null)?.purchase_month_rule
  const dates = (rows ?? []).map(r => String(r.issue_date ?? '').slice(0, 10)).filter(Boolean)
  const ctx =
    vehicles.length && dates.length
      ? await loadCarContext(
          companyId,
          dates.reduce((a, b) => (a < b ? a : b)),
          dates.reduce((a, b) => (a > b ? a : b)),
          (company as { tax_form?: string | null } | null)?.tax_form,
        )
      : null
  const now = new Date().toISOString()
  let booked = 0
  let cars = 0
  for (const r of rows ?? []) {
    // Paliwo i koszty auta: odliczenie VAT wg rodzaju auta (osobowe 50%, ciężarowe / po VAT-26 100%)
    const v = resolveVehicleCategory(cat.key, suggestVehicleBooking(r, vehicles))
    const rowCat = KPIR_CATEGORIES.find(c => c.key === v.category) ?? cat
    if (rowCat.key !== cat.key) cars++
    // Rata leasingu i ubezpieczenie auta osobowego: część kosztu wg limitu wartości auta, nie 75%
    const split =
      ctx && v.vehicle_id && ['car_mixed', 'car_business'].includes(rowCat.key) && rowCat.key !== cat.key
        ? autoCostSplit({ ...r, vehicle_id: v.vehicle_id }, vehicles, ctx)
        : null
    const header = split ? splitHeader(split) : null
    const update: Record<string, unknown> = {
      updated_at: now,
      booking_type: 'cost',
      kpir_category: header?.kpir_category ?? rowCat.key,
      vat_deduction: header?.vat_deduction ?? rowCat.vatDeduction ?? null,
      ...(split ? { car_split: split } : {}),
      ...(v.vehicle_id && !r.vehicle_id ? { vehicle_id: v.vehicle_id } : {}),
      booking_date: defaultBookingDate(rule, r.issue_date, r.acquisition_date),
      booked_at: now,
      booked_by: user.id,
      status: 'processed',
      review_status: r.review_status === 'new' ? 'accepted' : r.review_status,
    }
    // Zakup ze zdjęcia zaksięgowany ręcznie = zatwierdzony odczyt (jak przy pojedynczym „Zaksięguj”)
    if (r.photo_review_status === 'pending')
      Object.assign(update, { photo_review_status: 'approved', photo_reviewed_at: now, photo_reviewed_by: user.id })
    const { error: e } = await supabase
      .from('ksef_imported_invoices')
      .update(update)
      .eq('id', r.id)
      .eq('company_id', companyId)
    if (!e) booked++
  }
  after(() => checkCompanyIfClosed(companyId))
  return NextResponse.json({ booked, cars, skipped: Math.max(0, ids.length - (rows ?? []).length) })
}
