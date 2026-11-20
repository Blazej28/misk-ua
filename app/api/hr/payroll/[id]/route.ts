import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('payroll_lists', __id, { permission: 'hr' })
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const supabase = createServiceRoleClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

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
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: __id } = await params
  const __g = await requireRowCompanyAccess('payroll_lists', __id, { permission: 'hr' })
  if (__g.error) return __g.error
  try {
    const { id } = await params
    const supabase = createServiceRoleClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()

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
        company_id: data?.[0]?.company_id,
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
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
