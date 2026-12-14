import { NextRequest, NextResponse, after } from 'next/server'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { KPIR_CATEGORIES } from '@/lib/ksef/inbox-types'
import { clampMonths, isSpreadMode } from '@/lib/reports/cost-spread'
import { bookingDateForMonth, defaultBookingDate, isMonth } from '@/lib/ksef/booking-month'
import { PERSON_KEY_RE } from '@/lib/invoicing/refunds-core'
import { parseOffset, purchaseAfterOffset, purchaseRemaining } from '@/lib/invoicing/offset'
import { PAID_TEXTS } from '@/lib/invoicing/paid-status-texts'
import { PRIVATE_TEXTS as PT } from '@/lib/invoicing/private-purchase-texts'
import { resolveVehicleCategory, suggestVehicleBooking } from '@/lib/vehicles/vat'
import { companyVatVehicles } from '@/lib/vehicles/vat-server'
import { safeErrorText } from '@/lib/security/safe-error'

const REVIEW = ['new', 'accepted', 'to_clarify', 'rejected', 'hidden']
const PAYMENT = ['unpaid', 'partial', 'paid', 'transfer_ordered']

async function loadInvoice(id: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('ksef_imported_invoices').select('*').eq('id', id).maybeSingle()
  return { supabase, invoice: data }
}

/** GET /api/ksef/inbox/[id] — szczegóły pobranej faktury. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const { invoice } = await loadInvoice(id)
  if (!invoice) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  if (!(await hasCompanyAccess(user.id, invoice.company_id, user.role, undefined, 'accounting'))) {
    return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  }
  // Faktura / paragon ze zdjęcia: plik zdjęcia do podglądu obok opisu
  let photo: { id: string; file_url: string | null; mime_type: string | null; source: string | null } | null = null
  if (invoice.document_id) {
    const { data: doc } = await createServiceRoleClient().from('documents').select('id, file_url, mime_type, source').eq('id', invoice.document_id).maybeSingle()
    photo = doc ?? null
  }
  // Faktura od pracownika czekająca na opis fakturzystki: kto przysłał i jaki projekt proponuje AI
  let describe: { submitted_by_name: string | null; suggested_project: { id: string; name: string } | null; can_describe: boolean } | null = null
  if (invoice.description_status === 'to_describe') {
    const sb = createServiceRoleClient()
    const [{ data: who }, { data: proj }, canDescribe] = await Promise.all([
      invoice.submitted_by ? sb.from('users').select('name').eq('id', invoice.submitted_by).maybeSingle() : Promise.resolve({ data: null }),
      invoice.suggested_project_id ? sb.from('projects').select('id, name').eq('id', invoice.suggested_project_id).maybeSingle() : Promise.resolve({ data: null }),
      hasCompanyAccess(user.id, invoice.company_id, user.role, 'invoices'),
    ])
    describe = { submitted_by_name: (who?.name as string | undefined) ?? null, suggested_project: (proj as { id: string; name: string } | null) ?? null, can_describe: canDescribe }
  }
  // Faktura sprzedaży wystawiona w aplikacji i pobrana z powrotem z KSeF: otwieramy oryginał z aplikacji
  // (ten sam szablon, logo i PDF co przy wystawianiu), a nie uproszczoną wizualizację XML
  const app_invoice_id = invoice.subject_type === 'Subject1' ? await appInvoiceIdFor(invoice, user) : null
  // Logo firmy na podglądzie jej własnej faktury sprzedaży (szablon jak w aplikacji); zakup – bez logo
  let seller_logo: string | null = null
  if (invoice.subject_type === 'Subject1' && !app_invoice_id) {
    const { data: st } = await createServiceRoleClient().from('invoice_settings').select('logo_data').eq('company_id', invoice.company_id).maybeSingle()
    seller_logo = (st?.logo_data as string | null | undefined) ?? null
  }
  return NextResponse.json({ invoice, photo, describe, app_invoice_id, seller_logo })
}

async function appInvoiceIdFor(invoice: { company_id: string; ksef_number?: string | null }, user: { id: string; role?: string }): Promise<string | null> {
  if (!invoice.ksef_number) return null
  if (!(await hasCompanyAccess(user.id, invoice.company_id, user.role, 'invoices'))) return null
  const { data } = await createServiceRoleClient()
    .from('sales_invoices')
    .select('id')
    .eq('company_id', invoice.company_id)
    .eq('ksef_number', invoice.ksef_number)
    .neq('status', 'draft')
    .limit(1)
    .maybeSingle()
  return (data?.id as string | undefined) ?? null
}

/**
 * PATCH /api/ksef/inbox/[id]
 * Body (dowolne pola):
 *   review_status, payment_status, paid_amount, notes, category_id (kategoria kosztu, null = bez),
 *   vehicle_id (auto z modułu Pojazdy, null = bez),
 *   store_id (sklep z listy Sklepy, null = bez),
 *   project_id (tylko faktura zakupowa: projekt tej samej firmy, null = koszt ogólny),
 *   due_date (termin płatności YYYY-MM-DD, null = brak),
 *   cost_spread ('one_time'|'monthly'|'spread', null = jak w kategorii), spread_months, spread_start (YYYY-MM-DD, null = data faktury),
 *   booking: { type: 'cost'|'revenue'|'none', kpir_category, booking_date } (bez daty: wg reguły miesiąca firmy)
 *   move_to_month: 'YYYY-MM' (zaksięgowana faktura: przeniesienie do innego miesiąca księgowego)
 *   refund_status (karta bez pokrycia na wyciągu: 'to_refund' | 'refunded' | null)
 *   refund_to (komu zwrócić: 'u:<id użytkownika>' | 'e:<id pracownika>' | null = osoba, która przesłała)
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const { id } = await params
  const { supabase, invoice } = await loadInvoice(id)
  if (!invoice) return NextResponse.json({ error: 'Nie znaleziono faktury' }, { status: 404 })
  if (!(await hasCompanyAccess(user.id, invoice.company_id, user.role, 'documents'))) {
    return NextResponse.json({ error: 'Brak dostępu' }, { status: 403 })
  }
  after(() => checkCompanyIfClosed(invoice.company_id))

  const body = await request.json().catch(() => ({}))
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (body.review_status !== undefined) {
    if (!REVIEW.includes(body.review_status)) return NextResponse.json({ error: 'Zły status' }, { status: 400 })
    update.review_status = body.review_status
    update.reviewed_by = user.id
    update.reviewed_at = new Date().toISOString()
  }
  if (body.payment_status !== undefined) {
    if (!PAYMENT.includes(body.payment_status)) return NextResponse.json({ error: 'Zły status płatności' }, { status: 400 })
    update.payment_status = body.payment_status
    if (body.payment_status === 'paid') {
      update.paid_amount = invoice.gross_amount
      update.paid_at = new Date().toISOString().slice(0, 10)
    }
    if (body.payment_status === 'unpaid') {
      update.paid_amount = null
      update.paid_at = null
      // Do zapłaty: kompensata też znika (Cofnij przywraca ją z previous_payment)
      update.offset_amount = 0
      update.offset_date = null
      update.offset_doc = null
      // Ręcznie „do zapłaty”: automat gotówka/karta już tej faktury nie oznaczy
      update.payment_method = 'user'
      update.refund_status = null
    }
  }
  // „Cofnij” po zmianie statusu płatności z listy: przywraca stan sprzed zmiany (previous_payment z odpowiedzi)
  if (body.restore_payment && typeof body.restore_payment === 'object') {
    const r = body.restore_payment as Record<string, unknown>
    const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v : null)
    if (!PAYMENT.includes(String(r.payment_status))) return NextResponse.json({ error: 'Zły status płatności' }, { status: 400 })
    const amount = r.paid_amount == null ? null : Number(r.paid_amount)
    if (amount != null && (Number.isNaN(amount) || amount < 0)) return NextResponse.json({ error: 'Zła kwota' }, { status: 400 })
    if (![null, undefined, 'to_refund', 'refunded'].includes(r.refund_status as string | null | undefined)) {
      return NextResponse.json({ error: 'Zły status zwrotu' }, { status: 400 })
    }
    Object.assign(update, {
      payment_status: r.payment_status,
      paid_amount: amount,
      paid_at: date(r.paid_at),
      payment_method: typeof r.payment_method === 'string' ? r.payment_method.slice(0, 40) : null,
      refund_status: (r.refund_status as string | null | undefined) ?? null,
      refunded_at: date(r.refunded_at),
      offset_amount: Math.max(0, Number(r.offset_amount) || 0),
      offset_date: date(r.offset_date),
      offset_doc: typeof r.offset_doc === 'string' ? r.offset_doc.slice(0, 200) : null,
    })
  }
  // «Оплачено взаємозаліком…»: сума зарахована в оплату, окремо збережена з датою й документом
  if (body.offset !== undefined) {
    const o = parseOffset(body.offset, purchaseRemaining(invoice))
    if (typeof o === 'string') {
      const msg = o === 'date' ? PAID_TEXTS.offsetBadDate : o === 'too_much' ? PAID_TEXTS.offsetTooMuch : PAID_TEXTS.offsetBadAmount
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    const next = purchaseAfterOffset(invoice, o.amount)
    Object.assign(update, {
      ...next,
      offset_date: o.date,
      offset_doc: [invoice.offset_doc, o.doc].filter(Boolean).join('; ').slice(0, 200) || null,
      paid_at: next.payment_status === 'paid' ? o.date : null,
      ...(next.payment_status === 'paid' && next.offset_amount >= next.paid_amount - 0.005 ? { payment_method: 'compensation' } : {}),
    })
  }
  // Karta bez pokrycia na wyciągu: 'refunded' = zwrócono płacącemu, 'to_refund' = cofnij, null = nie dotyczy
  if (body.refund_status !== undefined) {
    if (![null, 'to_refund', 'refunded'].includes(body.refund_status)) return NextResponse.json({ error: 'Zły status zwrotu' }, { status: 400 })
    update.refund_status = body.refund_status
    update.refunded_at = body.refund_status === 'refunded' ? new Date().toISOString().slice(0, 10) : null
  }
  // Komu zwrócić: 'u:<id>' (osoba z zespołu) | 'e:<id>' (pracownik z Kadr) | null (osoba, która przesłała)
  if (body.refund_to !== undefined) {
    if (body.refund_to === null || body.refund_to === '') update.refund_to = null
    else if (typeof body.refund_to === 'string' && PERSON_KEY_RE.test(body.refund_to)) {
      const [kind, pid] = [body.refund_to[0], body.refund_to.slice(2)]
      const { data: ok } =
        kind === 'u'
          ? await supabase.from('company_users').select('id').eq('company_id', invoice.company_id).eq('user_id', pid).limit(1).maybeSingle()
          : await supabase.from('employees').select('id').eq('company_id', invoice.company_id).eq('id', pid).maybeSingle()
      if (!ok) return NextResponse.json({ error: 'Tej osoby nie ma w firmie' }, { status: 400 })
      update.refund_to = body.refund_to
    } else return NextResponse.json({ error: 'Zła osoba do zwrotu' }, { status: 400 })
  }
  // Prywatny zakup zapłacony z pieniędzy firmy (np. kartą służbową): poza kosztami, KPiR i VAT; osoba oddaje firmie
  if (body.private !== undefined) {
    if (body.private === null) {
      Object.assign(update, {
        private_status: null,
        private_by: null,
        private_marked_at: null,
        private_marked_by: null,
        private_settled_at: null,
      })
    } else {
      if (invoice.subject_type !== 'Subject2') return NextResponse.json({ error: PT.errOnlyPurchase }, { status: 400 })
      const by = (body.private as { by?: unknown }).by ?? null
      if (by !== null && (typeof by !== 'string' || !PERSON_KEY_RE.test(by)))
        return NextResponse.json({ error: PT.errPerson }, { status: 400 })
      update.private_by = by
      if (!invoice.private_status) {
        const today = new Date().toISOString().slice(0, 10)
        Object.assign(update, {
          private_status: 'owed',
          private_marked_at: new Date().toISOString(),
          private_marked_by: user.id,
          private_settled_at: null,
          // Nie idzie w koszty: zdejmujemy księgowanie (baza pilnuje tego też triggerem)
          booking_type: 'none',
          kpir_category: null,
          booking_date: null,
          booked_at: null,
          booked_by: null,
          vat_deduction: null,
          // Zapłacone pieniędzmi firmy – faktura nie wisi jako „do zapłaty” ani „do zwrotu pracownikowi”
          refund_status: null,
          refunded_at: null,
          ...(invoice.payment_status !== 'paid'
            ? {
                payment_status: 'paid',
                paid_amount: invoice.gross_amount,
                paid_at: invoice.issue_date || today,
                payment_method:
                  invoice.payment_method && invoice.payment_method !== 'user' ? invoice.payment_method : 'card',
              }
            : {}),
        })
      }
    }
  }
  if (body.private_settled !== undefined) {
    if (!invoice.private_status && !update.private_status)
      return NextResponse.json({ error: PT.errNotPrivate }, { status: 400 })
    Object.assign(update, {
      private_status: body.private_settled ? 'settled' : 'owed',
      private_settled_at: body.private_settled ? new Date().toISOString().slice(0, 10) : null,
    })
  }
  if (body.paid_amount !== undefined) {
    const n = Number(body.paid_amount)
    if (Number.isNaN(n) || n < 0) return NextResponse.json({ error: 'Zła kwota' }, { status: 400 })
    update.paid_amount = n
  }
  if (typeof body.notes === 'string') update.notes = body.notes.slice(0, 2000)
  if (body.due_date !== undefined) {
    if (body.due_date === null || body.due_date === '') update.due_date = null
    else if (typeof body.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.due_date) && !Number.isNaN(Date.parse(body.due_date))) update.due_date = body.due_date
    else return NextResponse.json({ error: 'Zły termin płatności' }, { status: 400 })
    update.due_date_checked_at = new Date().toISOString()
  }

  if (body.cost_spread !== undefined) {
    if (body.cost_spread === null || body.cost_spread === '') {
      Object.assign(update, { cost_spread: null, spread_months: null })
    } else if (isSpreadMode(body.cost_spread)) {
      update.cost_spread = body.cost_spread
      update.spread_months = body.cost_spread === 'spread' ? clampMonths(body.spread_months) : null
    } else return NextResponse.json({ error: 'Zły sposób rozłożenia kosztu' }, { status: 400 })
  }
  if (body.spread_start !== undefined) {
    if (body.spread_start === null || body.spread_start === '') update.spread_start = null
    else if (typeof body.spread_start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.spread_start) && !Number.isNaN(Date.parse(body.spread_start))) update.spread_start = body.spread_start
    else return NextResponse.json({ error: 'Zła data początku okresu' }, { status: 400 })
  }

  if (body.scope_id !== undefined) {
    if (body.scope_id === null || body.scope_id === '') update.scope_id = null
    else {
      const { data: sc } = await supabase.from('invoice_scopes').select('company_id, archived_at').eq('id', String(body.scope_id)).maybeSingle()
      if (!sc || sc.company_id !== invoice.company_id) return NextResponse.json({ error: 'Nie znaleziono zakresu' }, { status: 400 })
      if (sc.archived_at) return NextResponse.json({ error: 'Ten zakres jest zarchiwizowany' }, { status: 400 })
      update.scope_id = String(body.scope_id)
    }
  }
  if (body.store_id !== undefined) {
    if (body.store_id === null || body.store_id === '') update.store_id = null
    else {
      const { data: st } = await supabase.from('invoice_stores').select('company_id, archived_at').eq('id', String(body.store_id)).maybeSingle()
      if (!st || st.company_id !== invoice.company_id) return NextResponse.json({ error: 'Nie znaleziono sklepu' }, { status: 400 })
      if (st.archived_at) return NextResponse.json({ error: 'Ten sklep jest zarchiwizowany' }, { status: 400 })
      update.store_id = String(body.store_id)
    }
  }
  if (body.vehicle_id !== undefined) {
    if (body.vehicle_id === null || body.vehicle_id === '') update.vehicle_id = null
    else {
      const { data: veh } = await supabase.from('vehicles').select('company_id').eq('id', String(body.vehicle_id)).maybeSingle()
      if (!veh || veh.company_id !== invoice.company_id) return NextResponse.json({ error: 'Nie znaleziono auta' }, { status: 400 })
      update.vehicle_id = String(body.vehicle_id)
    }
  }
  if (body.category_id !== undefined) {
    // Ręczna zmiana: kategoria nie jest już „od AI”, a AI nie wraca do tej faktury
    update.category_ai = false
    update.category_ai_checked_at = new Date().toISOString()
    if (body.category_id === null || body.category_id === '') {
      update.category_id = null
    } else {
      const { data: cat } = await supabase.from('invoice_categories').select('company_id, archived_at').eq('id', String(body.category_id)).maybeSingle()
      if (!cat || cat.company_id !== invoice.company_id) return NextResponse.json({ error: 'Nie znaleziono kategorii' }, { status: 400 })
      if (cat.archived_at) return NextResponse.json({ error: 'Ta kategoria jest zarchiwizowana' }, { status: 400 })
      update.category_id = String(body.category_id)
    }
  }

  if (body.project_id !== undefined) {
    if (invoice.subject_type !== 'Subject2') {
      return NextResponse.json({ error: 'Projekt faktury sprzedaży zmienisz w sekcji Płatności' }, { status: 400 })
    }
    if (body.project_id === null || body.project_id === '') {
      update.project_id = null
    } else {
      const { data: proj } = await supabase.from('projects').select('company_id').eq('id', String(body.project_id)).maybeSingle()
      if (!proj || proj.company_id !== invoice.company_id) return NextResponse.json({ error: 'Nie znaleziono projektu' }, { status: 400 })
      update.project_id = String(body.project_id)
    }
    // Projekt wybrany ręcznie: znika oznaczenie „zaproponowało AI” (faktury ze zdjęć)
    if (invoice.project_ai) update.project_ai = false
    // Faktura od pracownika: projekt wybrany przez fakturzystkę (uprawnienie „Faktury”) = opis zatwierdzony
    if (invoice.description_status === 'to_describe' && update.project_id && (await hasCompanyAccess(user.id, invoice.company_id, user.role, 'invoices'))) {
      Object.assign(update, { description_status: 'described', described_by: user.id, described_at: new Date().toISOString() })
    }
    // Jeden projekt dla całej faktury kończy podział na pozycje („KILKA”)
    if (invoice.cost_split) {
      const del = await supabase.from('invoice_line_allocations').delete().eq('invoice_id', id)
      if (del.error) return NextResponse.json({ error: safeErrorText(del.error?.message) }, { status: 400 })
      update.cost_split = false
    }
  }

  if (body.booking) {
    const { type, kpir_category, booking_date } = body.booking
    if (type === 'none') {
      Object.assign(update, { booking_type: 'none', kpir_category: null, booking_date: null, booked_at: null, booked_by: null, vat_deduction: null })
    } else {
      if (type !== 'cost' && type !== 'revenue') return NextResponse.json({ error: 'Zły typ księgowania' }, { status: 400 })
      if (invoice.private_status && body.private !== null)
        return NextResponse.json({ error: PT.errBooking }, { status: 400 })
      let cat = KPIR_CATEGORIES.find(c => c.key === kpir_category)
      if (!cat || cat.type !== type) return NextResponse.json({ error: 'Wybierz kategorię KPiR pasującą do typu' }, { status: 400 })
      // Zakup za paliwo / auto z kategorią ogólną: odliczenie VAT wg rodzaju auta (osobowe 50%, ciężarowe / po VAT-26 100%)
      if (type === 'cost' && invoice.subject_type === 'Subject2') {
        const v = resolveVehicleCategory(cat.key, suggestVehicleBooking({ ...invoice, vehicle_id: (update.vehicle_id as string | null | undefined) ?? invoice.vehicle_id }, await companyVatVehicles(invoice.company_id)))
        cat = KPIR_CATEGORIES.find(c => c.key === v.category) ?? cat
        if (v.vehicle_id && !invoice.vehicle_id && update.vehicle_id === undefined) update.vehicle_id = v.vehicle_id
      }
      Object.assign(update, {
        booking_type: type,
        kpir_category: cat.key,
        vat_deduction: cat.vatDeduction ?? null,
        booking_date: booking_date || (await purchaseBookingDate(supabase, invoice)),
        booked_at: new Date().toISOString(),
        booked_by: user.id,
        status: 'processed',
        review_status: invoice.review_status === 'new' ? 'accepted' : invoice.review_status,
      })
      // Zakup ze zdjęcia zaksięgowany ręcznie = zatwierdzony odczyt
      if (invoice.photo_review_status === 'pending') {
        Object.assign(update, { photo_review_status: 'approved', photo_reviewed_at: new Date().toISOString(), photo_reviewed_by: user.id })
      }
    }
  }

  if (body.move_to_month !== undefined) {
    if (!isMonth(body.move_to_month)) return NextResponse.json({ error: 'Zły miesiąc' }, { status: 400 })
    const bookedType = (update.booking_type as string | undefined) ?? invoice.booking_type
    if (!bookedType || bookedType === 'none') return NextResponse.json({ error: 'Najpierw zaksięguj fakturę' }, { status: 400 })
    // Zamknięty miesiąc (skąd albo dokąd) blokuje przeniesienie – najpierw trzeba go otworzyć w „Zamknięciu miesiąca”
    const fromMonth = String(invoice.booking_date ?? invoice.issue_date ?? '').slice(0, 7)
    const months = [...new Set([fromMonth, body.move_to_month].filter(isMonth))]
    const { data: closed } = await supabase.from('month_closings').select('month').eq('company_id', invoice.company_id).eq('status', 'closed').in('month', months)
    if (closed?.length) {
      const list = closed.map((c: { month: string }) => `${c.month.slice(5, 7)}.${c.month.slice(0, 4)}`).join(' i ')
      return NextResponse.json({ error: `Miesiąc ${list} jest zamknięty. Otwórz go w „Zamknięciu miesiąca”, żeby przenieść fakturę ${invoice.invoice_number ?? ''}`.trim() }, { status: 409 })
    }
    update.booking_date = bookingDateForMonth(body.move_to_month, invoice.issue_date, invoice.acquisition_date)
  }

  const saved = await supabase.from('ksef_imported_invoices').update(update).eq('id', id).select('*').single()
  if (saved.error) return NextResponse.json({ error: safeErrorText(saved.error?.message) }, { status: 400 })
  let data = saved.data
  // Opis zatwierdzony wyborem projektu = szkic ze zdjęcia sprawdzony (bez drugiego „Zatwierdź” w karcie zdjęć)
  if (update.description_status === 'described' && data?.photo_review_status === 'pending') {
    const { approvePurchase } = await import('@/lib/documents/photo-review')
    const r = await approvePurchase(id, user.id)
    if (r.ok) ({ data } = await supabase.from('ksef_imported_invoices').select('*').eq('id', id).single())
  }
  // Stan płatności sprzed zmiany: lista odsyła go w restore_payment po kliknięciu „Cofnij”
  const previous_payment =
    body.payment_status !== undefined || body.offset !== undefined || (body.private && !invoice.private_status)
      ? {
          payment_status: invoice.payment_status ?? 'unpaid',
          paid_amount: invoice.paid_amount ?? null,
          paid_at: invoice.paid_at ?? null,
          payment_method: invoice.payment_method ?? null,
          refund_status: invoice.refund_status ?? null,
          refunded_at: invoice.refunded_at ?? null,
          offset_amount: invoice.offset_amount ?? 0,
          offset_date: invoice.offset_date ?? null,
          offset_doc: invoice.offset_doc ?? null,
        }
      : undefined
  return NextResponse.json({ invoice: data, previous_payment })
}

/** Domyślna data księgowania wg reguły miesiąca firmy (sprzedaż zawsze wg daty wystawienia). */
async function purchaseBookingDate(
  supabase: ReturnType<typeof createServiceRoleClient>,
  invoice: { company_id: string; subject_type: string | null; issue_date: string | null; acquisition_date: string | null },
) {
  if (invoice.subject_type === 'Subject1') return invoice.issue_date
  const { data } = await supabase.from('companies').select('purchase_month_rule').eq('id', invoice.company_id).maybeSingle()
  return defaultBookingDate((data as { purchase_month_rule?: string | null } | null)?.purchase_month_rule, invoice.issue_date, invoice.acquisition_date)
}
