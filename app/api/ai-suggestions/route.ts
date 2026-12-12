import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireSuperAdminUser } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

// POST - Create AI suggestion
export async function POST(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  const supabase = createServiceRoleClient()
  
  try {
    const body = await request.json()
    const {
      company_id,
      user_id,
      suggestion_type, // 'invoice', 'document', 'ocr', 'ksef', 'month_assignment', 'cost_classification', 'ai_response', 'missing_detection'
      module,
      description,
      source_id, // ID dokumentu źródłowego
      metadata,
    } = body

    if (!company_id || !suggestion_type || !module) {
      return NextResponse.json(
        { success: false, error: 'company_id, suggestion_type, and module are required' },
        { status: 400 }
      )
    }

    // Utwórz sugestię
    const { data, error } = await supabase
      .from('ai_suggestions')
      .insert({
        company_id,
        user_id,
        suggestion_type,
        module,
        description,
        source_id,
        metadata: metadata || {},
        status: 'pending', // pending, approved, rejected, applied
        created_at: new Date().toISOString(),
      })
      .select()
      .single()

    if (error) {
      console.error('[v0] Error creating AI suggestion:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to create suggestion' },
        { status: 500 }
      )
    }

    console.log('[v0] AI suggestion created:', {
      id: data.id,
      type: suggestion_type,
      module,
      company_id,
    })

    return NextResponse.json({
      success: true,
      data,
      message: 'Sugestia AI zapisana',
    })
  } catch (error) {
    console.error('[v0] Error in AI suggestions POST:', error)
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    )
  }
}

// GET - List AI suggestions with filters
export async function GET(request: NextRequest) {
  const __u = await requireSuperAdminUser()
  if (__u.error) return __u.error
  try {
    const { searchParams } = new URL(request.url)
    const companyId = searchParams.get('company_id')
    const status = searchParams.get('status')
    const module = searchParams.get('module')
    const type = searchParams.get('type')
    const limit = parseInt(searchParams.get('limit') || '50')
    const offset = parseInt(searchParams.get('offset') || '0')

    const supabase = createServiceRoleClient()

    let query = supabase
      .from('ai_suggestions')
      .select('*')
      .order('created_at', { ascending: false })

    // Filtry
    if (companyId) query = query.eq('company_id', companyId)
    if (status) query = query.eq('status', status)
    if (module) query = query.eq('module', module)
    if (type) query = query.eq('suggestion_type', type)

    // Paginacja
    query = query.range(offset, offset + limit - 1)

    const { data, error, count } = await query

    if (error) {
      console.error('[v0] Error fetching AI suggestions:', error)
      return NextResponse.json(
        { success: false, error: safeErrorText(error?.message) },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      data: data || [],
      total: count || 0,
    })
  } catch (error) {
    console.error('[v0] Error in GET AI suggestions:', error)
    return NextResponse.json(
      { success: false, error: 'Server error' },
      { status: 500 }
    )
  }
}
