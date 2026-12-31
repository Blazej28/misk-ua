import { readChecked } from '@/lib/supabase/checked'
import { apiError } from '@/lib/http/api-errors'
import { isPayrollLocked, PAYROLL_LOCKED_ERROR } from '@/lib/hr/payroll-lock'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

async function payrollListLocked(supabase: ReturnType<typeof createServiceRoleClient>, listId: string) {
  const { data, error } = await supabase.from('payroll_lists').select('status').eq('id', listId).maybeSingle()
  // Błąd bazy nie może wyglądać jak otwarta lista
  if (error) throw new Error(error.message)
  return isPayrollLocked(data?.status as string | null | undefined)
}

export async function GET(request: NextRequest) {
  const __g = await requireRowCompanyAccess('payroll_lists', new URL(request.url).searchParams.get('payrollListId'), {
    permission: 'hr',
    module: 'hr',
  })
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
    console.error('Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
}

export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireRowCompanyAccess('payroll_lists', __b?.payroll_list_id, {
    permission: 'hr',
    module: 'hr',
    write: true,
  })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const auth = await requireHrAccessForPayroll(body.payroll_list_id, { write: true })
    if (auth.error) return auth.error
    const user = auth.access.user
    // Zatwierdzona albo wypłacona lista jest zamknięta (audyt B-02)
    if (await payrollListLocked(supabase, String(body.payroll_list_id ?? '')))
      return NextResponse.json({ error: PAYROLL_LOCKED_ERROR }, { status: 409 })
    // Wpis zawsze trafia do firmy, do której należy lista płac
    const { id: _id, created_by: _cb, created_at: _ca, ...fields } = body as Record<string, unknown>
    fields.company_id = auth.companyId
    // Pracownik i umowa tylko z tej firmy – inaczej podsumowanie i PIT-11 pokazałyby dane pracownika innej firmy (audyt B-01)
    const [emp, con] = await Promise.all([
      supabase
        .from('employees')
        .select('id')
        .eq('company_id', auth.companyId)
        .eq('id', String(fields.employee_id ?? ''))
        .maybeSingle(),
      fields.contract_id
        ? supabase
            .from('employment_contracts')
            .select('id')
            .eq('company_id', auth.companyId)
            .eq('id', String(fields.contract_id))
            .maybeSingle()
        : Promise.resolve({ data: { id: null } }),
    ])
    if (!emp.data || !con.data)
      return NextResponse.json({ error: 'Nie znaleziono pracownika w tej firmie' }, { status: 404 })

    const { data, error } = await supabase
      .from('payroll_entries')
      .insert([{ ...fields, created_by: user.id }])
      .select()

    if (error) throw error
    return NextResponse.json(data?.[0], { status: 201 })
  } catch (error: any) {
    console.error('Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
}

/** PATCH { id, bonuses } – premia/dodatki pracownika na liście (potem „Nalicz ponownie”). */
export async function PATCH(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { id?: string; bonuses?: unknown }
  const supabase = createServiceRoleClient()
  const { data: entry } = await readChecked(
    supabase
      .from('payroll_entries')
      .select('id, payroll_list_id')
      .eq('id', String(body.id ?? ''))
      .maybeSingle(),
  )
  if (!entry) return apiError(404, 'entry_not_found')
  const g = await requireRowCompanyAccess('payroll_lists', entry.payroll_list_id as string, {
    permission: 'hr',
    module: 'hr',
    write: true,
  })
  if (g.error) return g.error
  const auth = await requireHrAccessForPayroll(entry.payroll_list_id as string, { write: true })
  if (auth.error) return auth.error
  if (await payrollListLocked(supabase, entry.payroll_list_id as string))
    return NextResponse.json({ error: PAYROLL_LOCKED_ERROR }, { status: 409 })
  const bonuses = Math.round(Math.max(0, Number(body.bonuses) || 0) * 100) / 100
  const { error } = await supabase
    .from('payroll_entries')
    .update({ bonuses, updated_at: new Date().toISOString() })
    .eq('id', entry.id)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true, bonuses })
}
