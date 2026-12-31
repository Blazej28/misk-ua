import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { employmentContractError, employmentContractRow, minimumWageWarning } from '@/lib/hr/employment-contract'
import { employmentContractSchema } from '@/lib/hr/employment-contract-schema'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }
const ACCESS = { permission: 'hr', module: 'hr' } as const

/** PATCH /api/hr/contracts/[id] – zmiana warunków umowy o pracę (albo samo zakończenie: { termination_date, termination_reason }). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('employment_contracts', id, { ...ACCESS, write: true })
  if (g.error) return g.error
  const companyId = g.companyId!
  const body = await request.json().catch(() => ({}))
  const supabase = createServiceRoleClient()

  if (body && typeof body === 'object' && 'termination_date' in body && !('employee_id' in body)) {
    const td = body.termination_date as string | null
    if (td !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(td))) return jsonError(400, 'Nieprawidłowa data zakończenia')
    const reason = typeof body.termination_reason === 'string' ? body.termination_reason.trim().slice(0, 255) : null
    const { data, error } = await supabase
      .from('employment_contracts')
      .update({
        termination_date: td,
        termination_reason: td ? reason : null,
        is_active: !td || td >= todayInCountry(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('company_id', companyId)
      .select()
      .single()
    if (error || !data) return jsonError(500, 'Nie udało się zapisać zakończenia umowy')
    return NextResponse.json({ contract: data })
  }

  const parsed = employmentContractSchema.safeParse({ ...body, company_id: companyId })
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane umowy')
  const v = parsed.data
  const err = employmentContractError(v)
  if (err) return jsonError(400, err)
  const { data: emp } = await supabase
    .from('employees')
    .select('id')
    .eq('id', v.employee_id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!emp) return jsonError(404, 'Nie znaleziono pracownika w tej firmie')
  const { data, error } = await supabase
    .from('employment_contracts')
    .update({ ...employmentContractRow(v), updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('company_id', companyId)
    .select()
    .single()
  if (error || !data) {
    console.error('[hr/contracts/id] PATCH', error)
    return jsonError(500, 'Nie udało się zapisać umowy')
  }
  return NextResponse.json({ contract: data, warning: minimumWageWarning(v) })
}

/** DELETE /api/hr/contracts/[id] – usunięcie umowy wpisanej przez pomyłkę (tylko gdy nie ma jej na żadnej liście płac). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('employment_contracts', id, { ...ACCESS, write: true })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { count } = await supabase
    .from('payroll_entries')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', g.companyId!)
    .eq('contract_id', id)
  if (count) return jsonError(409, 'Ta umowa jest już na liście płac – zamiast usuwać, wpisz datę zakończenia umowy')
  const { error } = await supabase.from('employment_contracts').delete().eq('id', id).eq('company_id', g.companyId!)
  if (error) return jsonError(500, 'Nie udało się usunąć umowy')
  return NextResponse.json({ ok: true })
}
