import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { EmploymentContract } from '@/lib/types'
import { requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * GET /api/hr/contracts
 * Get employment contracts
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

    let query = supabase
      .from('employment_contracts')
      .select(`
        *,
        employee:employees(first_name, last_name, email)
      `)

    query = query.eq('company_id', companyId!)

    const { data, error } = await query.order('start_date', { ascending: false })

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * POST /api/hr/contracts
 * Create a new contract
 */
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body: Partial<EmploymentContract> = await request.json()
    const auth = await requireHrAccess(body.company_id)
    if (auth.error) return auth.error
    const user = auth.access.user

    const { data, error } = await supabase
      .from('employment_contracts')
      .insert({
        ...body,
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
