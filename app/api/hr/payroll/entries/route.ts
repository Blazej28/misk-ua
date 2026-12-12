import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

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
      .select('*, employee:employees(first_name, last_name)')
      .eq('payroll_list_id', payrollListId!)
      .order('created_at')

    if (error) throw error
    return NextResponse.json(data || [])
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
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
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  }
}

/** PATCH { id, bonuses } – premia/dodatki pracownika na liście (potem „Nalicz ponownie”). */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { id?: string; bonuses?: unknown }
  const supabase = createServiceRoleClient()
  const { data: entry } = await supabase.from('payroll_entries').select('id, payroll_list_id').eq('id', String(body.id ?? '')).maybeSingle()
  if (!entry) return NextResponse.json({ error: 'Nie znaleziono wpisu' }, { status: 404 })
  const g = await requireRowCompanyAccess('payroll_lists', entry.payroll_list_id as string, { permission: 'hr', module: 'hr' })
  if (g.error) return g.error
  const auth = await requireHrAccessForPayroll(entry.payroll_list_id as string)
  if (auth.error) return auth.error
  const bonuses = Math.round(Math.max(0, Number(body.bonuses) || 0) * 100) / 100
  const { error } = await supabase.from('payroll_entries').update({ bonuses, updated_at: new Date().toISOString() }).eq('id', entry.id)
  if (error) return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  return NextResponse.json({ ok: true, bonuses })
}
