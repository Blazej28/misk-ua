import { apiError } from '@/lib/http/api-errors'
import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { hrRefsInCompany, pickFields, requireHrAccess } from '@/lib/hr/access'
import { Timesheet } from '@/lib/types'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

const TIMESHEET_FIELDS = ['employee_id', 'work_date', 'hours_worked', 'break_minutes', 'work_type', 'notes'] as const

/**
 * GET /api/hr/timesheets
 * Get timesheets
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

    let query = supabase.from('timesheets').select(`
        *,
        employee:employees(first_name, last_name)
      `)

    query = query.eq('company_id', companyId!)

    const { data, error } = await allRows(query.order('work_date', { ascending: false }))

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('Error:', error)
    return apiError(500, 'server')
  }
}

/**
 * POST /api/hr/timesheets
 * Create a new timesheet entry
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

    const body: Partial<Timesheet> = await request.json()
    const auth = await requireHrAccess(body.company_id, { write: true })
    if (auth.error) return auth.error
    const user = auth.access.user

    // Tylko pola formularza (bez zatwierdzenia z przeglądarki); pracownik z tej firmy (przegląd 15.12, B-05)
    const fields = pickFields(body, TIMESHEET_FIELDS)
    if (!(await hrRefsInCompany(body.company_id as string, fields))) {
      return NextResponse.json({ error: 'Pracownik nie należy do tej firmy' }, { status: 400 })
    }
    const { data, error } = await supabase
      .from('timesheets')
      .insert({
        ...fields,
        status: 'draft',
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
