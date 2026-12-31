import { apiError } from '@/lib/http/api-errors'
import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { hrRefsInCompany, pickFields, requireHrAccess } from '@/lib/hr/access'
import { HRAlert } from '@/lib/types'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

const ALERT_FIELDS = [
  'alert_type',
  'title',
  'description',
  'employee_id',
  'contract_id',
  'alert_date',
  'due_date',
  'status',
  'priority',
] as const

/**
 * GET /api/hr/alerts
 * Get HR alerts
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
    const status = searchParams.get('status')

    let query = supabase.from('hr_alerts').select('*')

    query = query.eq('company_id', companyId!)

    if (status) {
      query = query.eq('status', status)
    }

    const { data, error } = await query.order('alert_date', { ascending: false })

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('Error:', error)
    return apiError(500, 'server')
  }
}

/**
 * POST /api/hr/alerts
 * Create a new alert
 */
export async function POST(request: NextRequest) {
  const __b = await request
    .clone()
    .json()
    .catch(() => ({}))
  const __g = await requireCompanyAccess(__b?.company_id, { permission: 'hr', module: 'hr', write: true })
  if (__g.error) return __g.error
  try {
    const supabase = createServiceRoleClient()

    const body: Partial<HRAlert> = await request.json()
    const auth = await requireHrAccess(body.company_id, { write: true })
    if (auth.error) return auth.error
    const user = auth.access.user

    // Tylko pola formularza; pracownik i umowa muszą być z tej firmy (przegląd 15.12, B-05)
    const fields = pickFields(body, ALERT_FIELDS)
    if (!(await hrRefsInCompany(body.company_id as string, fields))) {
      return NextResponse.json({ error: 'Pracownik albo umowa nie należy do tej firmy' }, { status: 400 })
    }
    const { data, error } = await supabase
      .from('hr_alerts')
      .insert({
        ...fields,
        company_id: body.company_id,
        created_by: user.id,
      })
      .select()
      .single()

    if (error) throw error

    return NextResponse.json(data)
  } catch (error) {
    // Brak pola albo zły format to błąd zapytania (400), nie awaria serwera
    const message = (error as { message?: string } | null)?.message
    if (safeErrorStatus(message) < 500) return jsonError(safeErrorStatus(message), safeErrorText(message))
    console.error('Error:', error)
    return apiError(500, 'server')
  }
}
