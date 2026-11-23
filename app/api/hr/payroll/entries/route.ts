import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'

export async function GET(request: NextRequest) {
  const __g = await requireRowCompanyAccess('payroll_lists', new URL(request.url).searchParams.get('payrollListId'), { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const searchParams = request.nextUrl.searchParams
    const payrollListId = searchParams.get('payrollListId')
    const auth = await requireHrAccessForPayroll(payrollListId)
    if (auth.error) return auth.error

    const { data, error } = await supabase
      .from('payroll_entries')
      .select('*')
      .eq('payroll_list_id', payrollListId!)

    if (error) throw error
    return NextResponse.json(data || [])
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireRowCompanyAccess('payroll_lists', __b?.payroll_list_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const auth = await requireHrAccessForPayroll(body.payroll_list_id)
    if (auth.error) return auth.error
    const user = auth.access.user
    // Wpis zawsze trafia do firmy, do której należy lista płac
    if ('company_id' in body) body.company_id = auth.companyId

    const { data, error } = await supabase
      .from('payroll_entries')
      .insert([{ ...body, created_by: user.id }])
      .select()

    if (error) throw error
    return NextResponse.json(data?.[0], { status: 201 })
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
