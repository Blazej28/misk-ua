import { createServiceRoleClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'

export async function GET(request: NextRequest) {
  try {
    const supabase = createServiceRoleClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const searchParams = request.nextUrl.searchParams
    const payrollListId = searchParams.get('payrollListId')

    const { data, error } = await supabase
      .from('payroll_entries')
      .select('*')
      .eq('payroll_list_id', payrollListId)

    if (error) throw error
    return NextResponse.json(data || [])
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = createServiceRoleClient()
    const { data: { user } } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()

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
