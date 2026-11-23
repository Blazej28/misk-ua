import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { HRAlert } from '@/lib/types'
import { requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * GET /api/hr/alerts
 * Get HR alerts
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
    const status = searchParams.get('status')

    let query = supabase
      .from('hr_alerts')
      .select('*')

    query = query.eq('company_id', companyId!)

    if (status) {
      query = query.eq('status', status)
    }

    const { data, error } = await query.order('alert_date', { ascending: false })

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('[v0] Error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

/**
 * POST /api/hr/alerts
 * Create a new alert
 */
export async function POST(request: NextRequest) {
  const __b = await request.clone().json().catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr' })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body: Partial<HRAlert> = await request.json()
    const auth = await requireHrAccess(body.company_id)
    if (auth.error) return auth.error
    const user = auth.access.user

    const { data, error } = await supabase
      .from('hr_alerts')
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
