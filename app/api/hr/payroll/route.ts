import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * GET /api/hr/payroll - Get payroll lists
 * POST /api/hr/payroll - Create payroll list
 */

export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { permission: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const searchParams = request.nextUrl.searchParams
    const companyId = searchParams.get('companyId')

    if (!companyId) {
      return NextResponse.json({ error: 'Company ID required' }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('payroll_lists')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error: any) {
    console.error('[v0] Error fetching payrolls:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to fetch payrolls' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const { company_id, name, pay_period_start, pay_period_end, payment_date } = body

    const { data, error } = await supabase
      .from('payroll_lists')
      .insert([
        {
          company_id,
          name,
          pay_period_start,
          pay_period_end,
          payment_date,
          status: 'draft',
          created_by: user.id,
        },
      ])
      .select()

    if (error) throw error

    return NextResponse.json(data?.[0], { status: 201 })
  } catch (error: any) {
    console.error('[v0] Error creating payroll:', error)
    return NextResponse.json(
      { error: error.message || 'Failed to create payroll' },
      { status: 500 }
    )
  }
}
