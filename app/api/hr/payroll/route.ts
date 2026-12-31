import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/**
 * GET /api/hr/payroll - Get payroll lists
 * POST /api/hr/payroll - Create payroll list
 */

export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), {
    permission: 'hr',
    module: 'hr',
  })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const searchParams = request.nextUrl.searchParams
    const companyId = searchParams.get('companyId')

    const auth = await requireHrAccess(companyId)
    if (auth.error) return auth.error

    const { data, error } = await supabase
      .from('payroll_lists')
      .select('*')
      .eq('company_id', companyId)
      .order('created_at', { ascending: false })

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error: any) {
    console.error('Error fetching payrolls:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) || 'Failed to fetch payrolls' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const { company_id, name, pay_period_start, pay_period_end, payment_date } = body
    const auth = await requireHrAccess(company_id, { write: true })
    if (auth.error) return auth.error
    const user = auth.access.user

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
    console.error('Error creating payroll:', error)
    return NextResponse.json(
      { error: safeErrorText(error?.message) || 'Nie udało się utworzyć listy płac' },
      { status: safeErrorStatus(error?.message) },
    )
  }
}
