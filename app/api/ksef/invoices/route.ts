import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import axios from 'axios'

const KSEF_BASE = 'https://api.ksef.mf.gov.pl/v2'

/**
 * GET /api/ksef/invoices
 * 
 * Get paginated list of imported invoices with filtering
 * 
 * Query parameters:
 * - companyId: string (optional, defaults to first company if user has one)
 * - page: number (default: 1)
 * - pageSize: number (default: 25)
 * - search: string (search in invoice number, seller name, buyer name)
 * - subjectType: 'Subject1' | 'Subject2' (filter by subject type)
 * - status: string (filter by status)
 * - dateFrom: string (YYYY-MM-DD)
 * - dateTo: string (YYYY-MM-DD)
 * - sortBy: string (field name, default: 'issue_date')
 * - sortOrder: 'asc' | 'desc' (default: 'desc')
 */
export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient()
    
    // Get companyId from query params
    const searchParams = request.nextUrl.searchParams
    let companyId = searchParams.get('companyId')
    
    // If no companyId provided, get user and use their first company
    if (!companyId) {
      console.log('[v0] GET /api/ksef/invoices - No companyId provided, fetching user companies')
      const { data: { user }, error: userError } = await supabase.auth.getUser()
      
      if (userError || !user) {
        console.error('[v0] GET /api/ksef/invoices - No user found:', userError?.message)
        return NextResponse.json(
          { error: 'Unauthorized' },
          { status: 401 }
        )
      }
      
      // Get user's first company
      const { data: userCompanies, error: companiesError } = await supabase
        .from('company_users')
        .select('company_id')
        .eq('user_id', user.id)
        .limit(1)
      
      if (companiesError || !userCompanies || userCompanies.length === 0) {
        console.error('[v0] GET /api/ksef/invoices - No company found for user')
        return NextResponse.json({
          invoices: [],
          pagination: { page: 1, pageSize: 25, totalCount: 0, pageCount: 0 },
          message: 'Brak przypisanej firmy dla użytkownika',
        })
      }
      
      companyId = userCompanies[0].company_id
      console.log('[v0] GET /api/ksef/invoices - Using user first company:', companyId)
    }
    
    // Get KSeF integration token from database
    console.log('[v0] GET /api/ksef/invoices - fetching token for company:', companyId)
    const { data: integration, error: integrationError } = await supabase
      .from('ksef_integrations')
      .select('access_token, can_receive_invoices, can_send_invoices')
      .eq('company_id', companyId)
      .single()
    
    if (integrationError || !integration) {
      console.error('[v0] GET /api/ksef/invoices - No integration found:', integrationError?.message)
      // Return empty results instead of 404 - user needs to configure KSeF first
      return NextResponse.json({
        invoices: [],
        pagination: {
          page: 1,
          pageSize: 25,
          totalCount: 0,
          pageCount: 0,
        },
        message: 'KSeF integracja nie jest skonfigurowana dla tej firmy. Skonfiguruj integrację w ustawieniach KSeF.',
      })
    }
    
    const accessToken = integration.access_token
    if (!accessToken) {
      console.error('[v0] GET /api/ksef/invoices - No access token')
      return NextResponse.json({
        invoices: [],
        pagination: {
          page: 1,
          pageSize: 25,
          totalCount: 0,
          pageCount: 0,
        },
        message: 'Brak tokena dostępu do KSeF. Skonfiguruj integrację.',
      })
    }
    
    console.log('[v0] GET /api/ksef/invoices - got access token, making KSeF request')
    
    // Parse query parameters
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10))
    const pageSize = Math.max(1, parseInt(searchParams.get('pageSize') || '25', 10))
    const search = searchParams.get('search')?.trim()
    const subjectType = searchParams.get('subjectType')
    const status = searchParams.get('status')
    const dateFrom = searchParams.get('dateFrom')
    const dateTo = searchParams.get('dateTo')

    // Call KSeF query endpoint
    try {
      const headers = {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      }

      const now = new Date()
      const thirtyDaysAgo = new Date(now)
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30)

      const dateRange = {
        dateType: 'PermanentStorage',
        from: dateFrom ?? thirtyDaysAgo.toISOString().split('T')[0],
        to: dateTo ?? now.toISOString().split('T')[0],
      }

      // Fetch invoices from KSeF
      console.log('[v0] GET /api/ksef/invoices - calling KSeF query endpoint')
      const { data: ksefResponse } = await axios.post(
        `${KSEF_BASE}/invoices/query/metadata`,
        { subjectType: subjectType || 'Subject1', dateRange },
        { headers }
      )

      console.log('[v0] GET /api/ksef/invoices - got response:', {
        invoices: ksefResponse.results?.length,
        total: ksefResponse.pageInfo?.totalElementCount
      })

      // Return paginated results
      const invoices = ksefResponse.results || []
      const start = (page - 1) * pageSize
      const paginatedInvoices = invoices.slice(start, start + pageSize)

      return NextResponse.json({
        invoices: paginatedInvoices,
        pagination: {
          page,
          pageSize,
          totalCount: invoices.length,
          pageCount: Math.ceil(invoices.length / pageSize),
        },
      })
    } catch (ksefError: any) {
      console.error('[v0] GET /api/ksef/invoices - KSeF error:', {
        message: ksefError.message,
        status: ksefError.response?.status,
        data: ksefError.response?.data,
      })
      
      return NextResponse.json({
        invoices: [],
        pagination: {
          page: 1,
          pageSize: 25,
          totalCount: 0,
          pageCount: 0,
        },
        message: 'Błąd pobierania faktur z KSeF: ' + (ksefError.response?.data?.message || ksefError.message),
      })
    }
  } catch (error) {
    console.error('[v0] List invoices error:', error)
    return NextResponse.json({
      invoices: [],
      pagination: {
        page: 1,
        pageSize: 25,
        totalCount: 0,
        pageCount: 0,
      },
      message: 'Błąd wewnętrzny serwera',
    })
  }
}
