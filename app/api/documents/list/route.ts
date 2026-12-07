import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { docFlowStatus } from '@/lib/documents/flow'

// GET /api/documents/list?companyId=xxx - pobierz dokumenty firmy z tabeli documents
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { view: 'documents', ownOnly: true })
  if (__g.error) return __g.error
  const supabase = createServiceRoleClient()
  
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('companyId')
    const month = searchParams.get('month')

    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Wymagany jest companyId' },
        { status: 400 }
      )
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
      return query
    }

    let { data: documents, error } = await run(
      '*, project:projects(id, name), payment:bank_transactions(id, booking_date, amount, currency, counterparty_name, title), ksef_invoice:ksef_imported_invoices!ksef_invoice_id(origin, description_status, review_status, booking_type, photo_review_status, booked_at)',
    )
    // Baza bez migracji 102 (faktury ze zdjęć) nie zna origin
    if (error)
      ({ data: documents, error } = await run(
        '*, project:projects(id, name), payment:bank_transactions(id, booking_date, amount, currency, counterparty_name, title)',
      ))
    // Baza bez migracji 023 nie zna project_id / bank_transaction_id
    if (error) ({ data: documents, error } = await run('*'))

    if (error) {
      console.error('[documents/list] Error fetching documents:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd pobierania dokumentów' },
        { status: 500 }
      )
    }

    console.log('[documents/list] Fetched', documents?.length || 0, 'documents for company:', companyId)

    // Szczegóły operacji z wyciągu widzi tylko osoba z uprawnieniem „Rachunki bankowe i wyciągi”
    const canFinance = __g.access.permissions.includes('bank')
    const rows = ((documents ?? []) as unknown as Record<string, unknown>[]).map(d => {
      // Status w przepływie klient → księgowa (z faktury z KSeF, gdy dokument jest z nią powiązany)
      const ksef = (d.ksef_invoice ?? null) as { review_status?: string | null; booking_type?: string | null; photo_review_status?: string | null; booked_at?: string | null } | null
      const flow_status = docFlowStatus(
        { status: d.status as string | null, verification_status: d.verification_status as string | null, ksef_invoice_id: d.ksef_invoice_id as string | null },
        ksef && ksef.review_status !== undefined ? ksef : null,
      )
      const row = { ...d, flow_status }
      return canFinance || !d.payment ? row : { ...row, payment: { id: (d.payment as { id: string }).id } }
    })

    return NextResponse.json({
      success: true,
      documents: rows,
    })

  } catch (error) {
    console.error('[documents/list] API error:', error)
    return NextResponse.json(
      { success: false, error: 'Wewnętrzny błąd serwera' },
      { status: 500 }
    )
  }
}
