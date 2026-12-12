import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorText } from '@/lib/security/safe-error'

export async function GET(request: NextRequest) {
  const __g = await requireCompanyAccess(new URL(request.url).searchParams.get('companyId'), { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const searchParams = request.nextUrl.searchParams
    const companyId = searchParams.get('companyId')
    const type = searchParams.get('type') // 'zus' or 'pit'
    const auth = await requireHrAccess(companyId)
    if (auth.error) return auth.error

    if (type === 'zus') {
      const { data, error } = await supabase
        .from('zus_declarations')
        .select('*')
        .eq('company_id', companyId)

      if (error) throw error
      return NextResponse.json(data || [])
    } else if (type === 'pit') {
      const { data, error } = await supabase
        .from('pit_declarations')
        .select('*')
        .eq('company_id', companyId)

      if (error) throw error
      return NextResponse.json(data || [])
    }

    return NextResponse.json({ error: 'Type parameter required' }, { status: 400 })
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body = await request.json()
    const { declaration_type, ...data } = body
    const auth = await requireHrAccess(data.company_id)
    if (auth.error) return auth.error
    const user = auth.access.user

    let table = ''
    if (['rca', 'rza', 'rsa', 'dra'].includes(declaration_type)) {
      table = 'zus_declarations'
    } else if (['pit_4r', 'pit_11', 'pit_8ar'].includes(declaration_type)) {
      table = 'pit_declarations'
    } else if (declaration_type === 'ppk') {
      table = 'ppk_declarations'
    } else if (declaration_type === 'pfron') {
      table = 'pfron_declarations'
    }
    if (!table) {
      return NextResponse.json({ error: 'Nieznany typ deklaracji' }, { status: 400 })
    }

    const { data: result, error } = await supabase
      .from(table)
      .insert([{ ...data, declaration_type, created_by: user.id }])
      .select()

    if (error) throw error
    return NextResponse.json(result?.[0], { status: 201 })
  } catch (error: any) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: 500 })
  }
}
