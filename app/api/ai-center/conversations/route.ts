import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireSuperAdminUser, requireUser } from '@/lib/auth/company-access'
import { syncConversations } from '@/lib/ai-center/sync'
import { safeErrorText } from '@/lib/security/safe-error'

// Helper: Get user's accessible company IDs
async function getUserAccessibleCompanyIds(supabase: ReturnType<typeof createServiceRoleClient>, userId: string, userRole: string): Promise<string[]> {
  // Super admin can access all companies
  if (userRole === 'super_admin') {
    const { data: allCompanies } = await supabase
      .from('companies')
      .select('id')
    return allCompanies?.map(c => c.id) || []
  }
  
  // For all other users, get companies they have access to via company_users
  const { data: companyUsers } = await supabase
    .from('company_users')
    .select('company_id')
    .eq('user_id', userId)
  
  return companyUsers?.map(cu => cu.company_id) || []
}

// GET /api/ai-center/conversations - lista konwersacji
export async function GET(request: NextRequest) {
  const __u = await requireUser()
  if (__u.error) return __u.error
  try {
    const supabase = createServiceRoleClient()
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const userId = __u.user.id
    const userRole = __u.user.role
    const status = searchParams.get('status')
    const limit = parseInt(searchParams.get('limit') || '50')
    const offset = parseInt(searchParams.get('offset') || '0')

    // SECURITY: If user_id is provided, filter by user's accessible companies
    let accessibleCompanyIds: string[] = []
    
    if (userId) {
      accessibleCompanyIds = await getUserAccessibleCompanyIds(supabase, userId, userRole)
      
      // If user has no companies, return empty list (except for super_admin creating conversations)
      if (accessibleCompanyIds.length === 0 && userRole !== 'super_admin') {
        return NextResponse.json({
          success: true,
          conversations: [],
          total: 0,
          message: 'User has no accessible companies'
        })
      }
    }

    // Nowe wiadomości WhatsApp dopisujemy do rozmów (jedna rozmowa na numer i firmę)
    await syncConversations(supabase)

    // Build query with proper filtering
    let query = supabase
      .from('conversations')
      .select('*')
      .order('last_message_at', { ascending: false, nullsFirst: false })
    // Księgowa nie widzi rozmów, w których są tylko pytania o program, pogaduszki albo treści nieprzyzwoite
    if (userRole !== 'super_admin') query = query.not('last_message_at', 'is', null)
    
    // SECURITY: Filter by company_id
    if (companyId) {
      // If specific company requested, verify user has access
      if (userId && userRole !== 'super_admin' && !accessibleCompanyIds.includes(companyId)) {
        return NextResponse.json({
          success: false,
          error: 'Access denied to this company'
        }, { status: 403 })
      }
      query = query.eq('company_id', companyId)
    } else if (userId && userRole !== 'super_admin') {
      // No specific company - filter to user's accessible companies only
      if (accessibleCompanyIds.length > 0) {
        query = query.in('company_id', accessibleCompanyIds)
      } else {
        // User has no companies, return empty
        return NextResponse.json({
          success: true,
          conversations: [],
          total: 0
        })
      }
    }
    // For super_admin without company_id filter, show all (no filter added)
    
    // Add status filter if provided
    if (status) {
      query = query.eq('status', status)
    }
    
    // Add pagination
    query = query.range(offset, offset + limit - 1)

    const { data, error } = await query

    if (error) {
      console.error('[v0] Error fetching conversations:', error)
      return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })
    }
    const conversations = data ?? []

    // Pobierz dane firm dla konwersacji
    const companyIds = [...new Set(conversations.filter(c => c.company_id).map(c => c.company_id))]
    
    let companiesMap: Record<string, any> = {}
    if (companyIds.length > 0) {
      const { data: companies } = await supabase
        .from('companies')
        .select('id, name, nip')
        .in('id', companyIds)
      
      if (companies) {
        companiesMap = Object.fromEntries(companies.map(c => [c.id, c]))
      }
    }

    // Dołącz dane firm do konwersacji
    const conversationsWithCompanies = conversations.map(conv => ({
      ...conv,
      company: conv.company_id ? companiesMap[conv.company_id] : null
    }))

    return NextResponse.json({
      success: true,
      conversations: conversationsWithCompanies,
      total: conversations.length
    })
  } catch (error) {
    console.error('[v0] Error in conversations API:', error)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/ai-center/conversations - utwórz nową konwersację
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  if (__b?.company_id) {
    const __g = await requireCompanyAccess(__b.company_id)
    if (__g.error) return __g.error
  } else {
    // Rozmowa bez firmy: tylko superadmin (konto biura zakłada się samo i nie może tworzyć rozmów z dowolnym numerem)
    const __s = await requireSuperAdminUser()
    if (__s.error) return __s.error
  }
  try {
    const body = await request.json()
    const { contact_phone, contact_name, company_id } = body

    if (!contact_phone) {
      return NextResponse.json({ success: false, error: 'contact_phone is required' }, { status: 400 })
    }

    const supabase = createServiceRoleClient()
    // Sprawdź czy konwersacja już istnieje (jedna na numer i firmę)
    let existingQuery = supabase.from('conversations').select('id').eq('contact_phone', contact_phone)
    existingQuery = company_id ? existingQuery.eq('company_id', company_id) : existingQuery.is('company_id', null)
    const { data: existing } = await existingQuery.maybeSingle()

    if (existing) {
      return NextResponse.json({ success: true, conversation: existing, message: 'Conversation already exists' })
    }

    // Utwórz nową konwersację
    const { data: conversation, error } = await supabase
      .from('conversations')
      .insert({
        contact_phone,
        contact_name,
        company_id,
        status: 'active'
      })
      .select()
      .single()

    if (error) {
      return NextResponse.json({ success: false, error: safeErrorText(error?.message) }, { status: 500 })
    }

    return NextResponse.json({ success: true, conversation })
  } catch (error) {
    console.error('[v0] Error creating conversation:', error)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}
