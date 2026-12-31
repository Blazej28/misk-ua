import { HOME_CURRENCY, isHomeCurrency } from '@/lib/invoicing/home-currency'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { defaultBookingDate } from '@/lib/ksef/booking-month'
import { monthBounds } from './vat-register'
import { suggestVehicleBooking, type VehicleSuggestion } from '@/lib/vehicles/vat'
import { companyVatVehicles } from '@/lib/vehicles/vat-server'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Porównanie faktur zakupowych z JPK (Rejestry VAT i JPK → karta „Porównanie z JPK”).
 * Do JPK trafiają tylko zakupy zaksięgowane jako koszt. Tu widać zakupy z KSeF i ze zdjęć,
 * które należą do miesiąca (wg reguły miesiąca firmy), a nie są zaksięgowane — dlatego ich nie ma w JPK.
 */
export interface UnbookedPurchase {
  id: string
  invoice_number: string | null
  seller_name: string | null
  seller_nip: string | null
  issue_date: string | null
  net: number
  vat: number
  gross: number
  currency: string
  /** szkic ze zdjęcia czekający na zatwierdzenie odczytu */
  photo_pending: boolean
  /** faktura od pracownika czekająca na opis */
  to_describe: boolean
  /** paliwo / koszt auta: z jakim odliczeniem VAT zostanie zaksięgowany */
  vehicle: VehicleSuggestion | null
}

export interface PurchaseReconciliation {
  unbooked: UnbookedPurchase[]
  unbookedNet: number
  unbookedVat: number
}

const num = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100

/** Pure: które niezaksięgowane zakupy należą do miesiąca (reguła firmy: data wystawienia albo otrzymania). */
export function pickUnbookedForMonth<
  T extends { issue_date: string | null; acquisition_date: string | null; review_status?: string | null },
>(rows: T[], rule: string | null | undefined, year: number, month: number): T[] {
  const { from, to } = monthBounds(year, month)
  return rows.filter(r => {
    if (r.review_status === 'rejected' || r.review_status === 'hidden') return false
    const d = defaultBookingDate(rule, r.issue_date, r.acquisition_date)
    return !!d && d >= from && d <= to
  })
}

export async function loadPurchaseReconciliation(
  companyId: string,
  year: number,
  month: number,
): Promise<PurchaseReconciliation> {
  const supabase = createServiceRoleClient()
  const { from, to } = monthBounds(year, month)
  // Zapas ±40 dni: data otrzymania może być w innym miesiącu niż data wystawienia
  const shift = (iso: string, days: number) => {
    const d = new Date(iso + 'T12:00:00Z')
    d.setUTCDate(d.getUTCDate() + days)
    return d.toISOString().slice(0, 10)
  }
  const [vehicles, { data: company }, { data: rows, error }] = await Promise.all([
    companyVatVehicles(companyId),
    supabase.from('companies').select('purchase_month_rule').eq('id', companyId).maybeSingle(),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select(
          'id, invoice_number, seller_name, seller_nip, issue_date, acquisition_date, net_amount, vat_amount, gross_amount, net_pln, vat_pln, currency, review_status, photo_review_status, description_status, vehicle_id, xml_content',
        )
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject2')
        // koszt bez daty księgowania też nie wchodzi do rejestru VAT, więc trzeba go tu pokazać
        .or('booking_type.eq.none,and(booking_type.eq.cost,booking_date.is.null)')
        .gte('issue_date', shift(from, -40))
        .lte('issue_date', shift(to, 40))
        .order('issue_date'),
    ),
  ])
  if (error) throw new Error(error.message)
  const rule = (company as { purchase_month_rule?: string | null } | null)?.purchase_month_rule
  const picked = pickUnbookedForMonth(rows ?? [], rule, year, month)
  const unbooked: UnbookedPurchase[] = picked.map(r => {
    const pln = isHomeCurrency(r.currency)
    return {
      id: r.id,
      invoice_number: r.invoice_number,
      seller_name: r.seller_name,
      seller_nip: r.seller_nip,
      issue_date: r.issue_date,
      net: num(pln ? r.net_amount : (r.net_pln ?? r.net_amount)),
      vat: num(pln ? r.vat_amount : (r.vat_pln ?? r.vat_amount)),
      gross: num(r.gross_amount),
      currency: r.currency ?? HOME_CURRENCY,
      photo_pending: r.photo_review_status === 'pending',
      to_describe: r.description_status === 'to_describe',
      vehicle: suggestVehicleBooking(r, vehicles),
    }
  })
  return {
    unbooked,
    unbookedNet: num(unbooked.reduce((t, r) => t + r.net, 0)),
    unbookedVat: num(unbooked.reduce((t, r) => t + r.vat, 0)),
  }
}
