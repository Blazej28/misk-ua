import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { sanitizeEmployeeInput } from '@/lib/hr/employee-fields'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/hr/employees/[id] — dane jednego pracownika */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('employees', id, { permission: 'hr', module: 'hr' })
  if (g.error) return g.error
  try {
    const supabase = createServiceRoleClient()
    const { data, error } = await supabase.from('employees').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    if (!data) return apiError(404, 'not_found')
    return NextResponse.json(data)
  } catch (error) {
    console.error('[hr/employees/id] GET', error)
    return apiError(500, 'server')
  }
}

/** PATCH /api/hr/employees/[id] — zmiana danych pracownika (bez zmiany firmy) */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('employees', id, { permission: 'hr', module: 'hr', write: true })
  if (g.error) return g.error
  try {
    const parsed = sanitizeEmployeeInput(await request.json().catch(() => ({})), { partial: true })
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })

    const supabase = createServiceRoleClient()
    const { data, error } = await supabase
      .from('employees')
      .update({ ...parsed.data, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select()
      .single()
    if (error) throw error
    return NextResponse.json(data)
  } catch (error) {
    console.error('[hr/employees/id] PATCH', error)
    return apiError(500, 'save_changes_failed')
  }
}
