import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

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
      '*, project:projects(id, name), payment:bank_transactions(id, booking_date, amount, currency, counterparty_name, title), ksef_invoice:ksef_imported_invoices!ksef_invoice_id(origin, description_status)',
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
    const rows = ((documents ?? []) as unknown as Record<string, unknown>[]).map(d =>
      canFinance || !d.payment ? d : { ...d, payment: { id: (d.payment as { id: string }).id } },
    )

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
