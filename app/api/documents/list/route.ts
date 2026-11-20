import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

// GET /api/documents/list?companyId=xxx - pobierz dokumenty firmy z tabeli documents
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { view: 'documents' })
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

    // Pobierz dokumenty z tabeli documents
    let query = supabase
      .from('documents')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })

    if (month && month !== 'all') {
      query = query.eq('month', month)
    }

    const { data: documents, error } = await query

    if (error) {
      console.error('[documents/list] Error fetching documents:', error)
      return NextResponse.json(
        { success: false, error: 'Błąd pobierania dokumentów' },
        { status: 500 }
      )
    }

    console.log('[documents/list] Fetched', documents?.length || 0, 'documents for company:', companyId)

    return NextResponse.json({
      success: true,
      documents: documents || [],
    })

  } catch (error) {
    console.error('[documents/list] API error:', error)
    return NextResponse.json(
      { success: false, error: 'Wewnętrzny błąd serwera' },
      { status: 500 }
    )
  }
}
