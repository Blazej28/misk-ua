import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { sanitizeEmployeeInput } from '@/lib/hr/employee-fields'
import { requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * GET /api/hr/employees
 * Get employees list with optional search and filtering
 */
export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const searchParams = request.nextUrl.searchParams
    const companyId = searchParams.get('companyId')
    const auth = await requireHrAccess(companyId)
    if (auth.error) return auth.error
    const search = searchParams.get('search')

    let query = supabase
      .from('employees')
      .select('*')

    query = query.eq('company_id', companyId!)

    if (search) {
      const searchTerm = `%${search.replace(/[%_,()"\\*]/g, " ").trim().slice(0, 80)}%`
      query = query.or(`first_name.ilike.${searchTerm},last_name.ilike.${searchTerm},email.ilike.${searchTerm}`)
    }

    const { data, error } = await query.order('last_name', { ascending: true })

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * POST /api/hr/employees
 * Create a new employee
 */
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const auth = await requireHrAccess(body?.company_id)
    if (auth.error) return auth.error
    const user = auth.access.user

    const parsed = sanitizeEmployeeInput(body)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const { data, error } = await supabase
      .from('employees')
      .insert({
        ...parsed.data,
        company_id: body.company_id,
        created_by: user.id,
      })
      .select()
      .single()

    if (error) throw error

    return NextResponse.json(data)
  } catch (error) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
