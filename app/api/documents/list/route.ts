import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { docFlowStatus } from '@/lib/documents/flow'
import { hiddenHrDocumentIds } from '@/lib/documents/hr-only'
import { allRows } from '@/lib/supabase/fetch-all'
import { bankVisibility } from '@/lib/bank/accountant-visibility'
import { todayInCountry } from '@/lib/today'

// GET /api/documents/list?companyId=xxx - pobierz dokumenty firmy z tabeli documents
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), {
    view: 'documents',
    ownOnly: true,
  })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()

  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('companyId')
    const month = searchParams.get('month')

    if (!companyId) {
      return NextResponse.json({ success: false, error: 'Wymagany jest companyId' }, { status: 400 })
    }

    // Pobierz dokumenty z tabeli documents (z projektem i podpiętą płatnością)
    const run = (select: string) => {
      let query = supabase
        .from('documents')
        .select(select)
        .eq('company_id', companyId)
        .order('created_at', { ascending: false })
      if (month && month !== 'all') query = query.eq('month', month)
      // Pracownik: tylko dokumenty, które sam dodał
      if (__g.access.ownOnly) query = query.eq('uploaded_by', __g.access.user.id)
      return allRows(query)
    }

    let { data: documents, error } = await run(
      '*, project:projects(id, name), payment:bank_transactions(id, booking_date, amount, currency, counterparty_name, title, bank_account_id), ksef_invoice:ksef_imported_invoices!ksef_invoice_id(origin, description_status, review_status, booking_type, photo_review_status, booked_at)',
    )
    // Baza bez migracji 102 (faktury ze zdjęć) nie zna origin
    if (error)
      ({ data: documents, error } = await run(
        '*, project:projects(id, name), payment:bank_transactions(id, booking_date, amount, currency, counterparty_name, title, bank_account_id)',
      ))
    // Baza bez migracji 023 nie zna project_id / bank_transaction_id
    if (error) ({ data: documents, error } = await run('*'))

    if (error) {
      console.error('[documents/list] Error fetching documents:', error)
      return NextResponse.json({ success: false, error: 'Błąd pobierania dokumentów' }, { status: 500 })
    }

    // Szczegóły operacji z wyciągu widzi tylko osoba z uprawnieniem „Rachunki bankowe i wyciągi”
    const canFinance = __g.access.permissions.includes('bank')
    // i tylko z rachunków, które właściciel udostępnił księgowej
    const vis = await bankVisibility(companyId, __g.access)
    // „Do weryfikacji, czy dotyczy firmy” przy dokumencie, którego faktura jest już zatwierdzona / opisana / zaksięgowana
    // w Faktury → Zakupy: zatwierdzenie = potwierdzenie, że dotyczy firmy (czerwony baner nie wisi po zatwierdzeniu).
    const confirmedIds: string[] = []
    for (const d of (documents ?? []) as unknown as Record<string, unknown>[]) {
      const inv = (d.ksef_invoice ?? null) as {
        review_status?: string | null
        booking_type?: string | null
        photo_review_status?: string | null
        description_status?: string | null
        booked_at?: string | null
      } | null
      if (d.verification_status !== 'to_verify' || !inv || inv.review_status === 'rejected') continue
      const confirmed =
        inv.review_status === 'accepted' ||
        inv.photo_review_status === 'approved' ||
        inv.description_status === 'described' ||
        (!!inv.booking_type && inv.booking_type !== 'none') ||
        !!inv.booked_at
      if (!confirmed) continue
      d.verification_status = 'ok'
      d.verification_note = `Potwierdzone ręcznie (${todayInCountry()}, faktura zatwierdzona w Zakupach)`
      confirmedIds.push(String(d.id))
    }
    if (confirmedIds.length) {
      const { error: confirmError } = await supabase
        .from('documents')
        .update({
          verification_status: 'ok',
          verification_note: `Potwierdzone ręcznie (${todayInCountry()}, faktura zatwierdzona w Zakupach)`,
        })
        .in('id', confirmedIds)
        .eq('verification_status', 'to_verify')
      if (confirmError) console.error('[documents/list] potwierdzenie po zatwierdzeniu faktury:', confirmError.message)
    }
    // Akta i listy płac (ze starego biura i od księgowej) – tylko z Kadrami (S3-N02)
    const hiddenHr = await hiddenHrDocumentIds(__g.access, companyId)
    const rows = ((documents ?? []) as unknown as Record<string, unknown>[])
      .filter(d => !hiddenHr.has(String(d.id)))
      .map(d => {
        // Status w przepływie klient → księgowa (z faktury z KSeF, gdy dokument jest z nią powiązany)
        const ksef = (d.ksef_invoice ?? null) as {
          review_status?: string | null
          booking_type?: string | null
          photo_review_status?: string | null
          booked_at?: string | null
        } | null
        const flow_status = docFlowStatus(
          {
            status: d.status as string | null,
            verification_status: d.verification_status as string | null,
            ksef_invoice_id: d.ksef_invoice_id as string | null,
          },
          ksef && ksef.review_status !== undefined ? ksef : null,
        )
        const row = { ...d, flow_status }
        if (!d.payment) return row
        const { bank_account_id, ...payment } = d.payment as { id: string; bank_account_id: string | null }
        return { ...row, payment: canFinance && vis.sees(bank_account_id) ? payment : { id: payment.id } }
      })

    // Kto wrzucił dokument (Moje dokumenty → mały napis pod teczką)
    const uploaderIds = [
      ...new Set(
        rows
          .map(r => (r as { uploaded_by?: unknown }).uploaded_by)
          .filter((x): x is string => typeof x === 'string' && /^[0-9a-f-]{36}$/i.test(x)),
      ),
    ]
    const { data: uploaders } = uploaderIds.length
      ? await supabase.from('users').select('id, name, email').in('id', uploaderIds)
      : { data: [] }
    const uploaderName = new Map(
      ((uploaders ?? []) as { id: string; name: string | null; email: string | null }[]).map(u => [
        u.id,
        u.name || u.email || null,
      ]),
    )
    const withUploader = rows.map(r => {
      const by = (r as { uploaded_by?: unknown }).uploaded_by
      return { ...r, uploaded_by_name: typeof by === 'string' ? (uploaderName.get(by) ?? null) : null }
    })

    return NextResponse.json({
      success: true,
      documents: withUploader,
    })
  } catch (error) {
    console.error('[documents/list] API error:', error)
    return apiError(500, 'server')
  }
}
