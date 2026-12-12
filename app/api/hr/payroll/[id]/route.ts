import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('payroll_lists', __id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const auth = await requireHrAccessForPayroll(id)
    if (auth.error) return auth.error
    const supabase = createServiceRoleClient()

    const { data, error } = await supabase
      .from('payroll_lists')
      .select('*')
      .eq('id', id)
      .single()

    if (error) throw error
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    return NextResponse.json(data)
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('payroll_lists', __id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const auth = await requireHrAccessForPayroll(id)
    if (auth.error) return auth.error
    const supabase = createServiceRoleClient()

    const user = auth.access.user
    // Firmy i identyfikatora listy nie da się zmienić
    const { id: _id, company_id: _companyId, ...body } = await request.json()

    const { data, error } = await supabase
      .from('payroll_lists')
      .update({
        ...body,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select()

    if (error) throw error

    await supabase.from('payroll_audit_log').insert([
      {
        company_id: auth.companyId,
        payroll_list_id: id,
        action: 'modified',
        entity_type: 'payroll_list',
        changes: body,
        changed_by: user.id,
      },
    ])

    return NextResponse.json(data?.[0])
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  }
}
