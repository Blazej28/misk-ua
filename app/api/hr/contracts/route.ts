import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError } from '@/lib/auth/company-access'
import { nextContractNumber } from '@/lib/hr/contracts/templates'
import { employmentContractError, employmentContractRow, minimumWageWarning } from '@/lib/hr/employment-contract'
import { employmentContractSchema } from '@/lib/hr/employment-contract-schema'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/**
 * GET /api/hr/contracts?companyId=… – umowy o pracę firmy (z danymi pracownika).
 *  &next=1 → { number, place } – podpowiedź kolejnego numeru „UoP n/RRRR” i miejscowości do nowej umowy.
 */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()

  if (request.nextUrl.searchParams.get('next')) {
    const [{ data: own }, { data: workers }, { data: company }] = await Promise.all([
      supabase.from('employment_contracts').select('contract_number').eq('company_id', companyId!),
      supabase.from('attendance_workers').select('contract_number').eq('company_id', companyId!),
      supabase.from('companies').select('city').eq('id', companyId!).maybeSingle(),
    ])
    const numbers = [...(own ?? []), ...(workers ?? [])].map(r => r.contract_number as string | null)
    const year = Number(todayInCountry().slice(0, 4))
    return NextResponse.json({
      number: nextContractNumber(numbers, year, 'employment_contract'),
      place: (company?.city as string) ?? '',
    })
  }

  const { data, error } = await supabase
    .from('employment_contracts')
    .select('*, employee:employees(first_name, last_name, email, position, status)')
    .eq('company_id', companyId!)
    .order('start_date', { ascending: false })
  if (error) {
    console.error('[hr/contracts] GET', error)
    return jsonError(500, 'Nie udało się wczytać umów')
  }
  return NextResponse.json(data ?? [])
}

/** POST /api/hr/contracts – nowa umowa o pracę (warunki z art. 29 § 1 Kodeksu pracy). */
export async function POST(request: NextRequest) {
  const parsed = employmentContractSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return jsonError(400, parsed.error.issues[0]?.message ?? 'Nieprawidłowe dane umowy')
  const v = parsed.data
  const auth = await requireHrAccess(v.company_id, { write: true })
  if (auth.error) return auth.error
  const err = employmentContractError(v)
  if (err) return jsonError(400, err)

  const supabase = createServiceRoleClient()
  const { data: emp } = await supabase
    .from('employees')
    .select('id, position')
    .eq('id', v.employee_id)
    .eq('company_id', v.company_id)
    .maybeSingle()
  if (!emp) return jsonError(404, 'Nie znaleziono pracownika w tej firmie')

  const { data, error } = await supabase
    .from('employment_contracts')
    .insert({ ...employmentContractRow(v), is_active: true, created_by: auth.access.user.id })
    .select()
    .single()
  if (error || !data) {
    console.error('[hr/contracts] POST', error)
    return jsonError(500, 'Nie udało się zapisać umowy')
  }
  // stanowisko z umowy uzupełnia dane pracownika, gdy było puste
  if (!emp.position)
    await supabase
      .from('employees')
      .update({ position: v.position, updated_at: new Date().toISOString() })
      .eq('id', v.employee_id)
  return NextResponse.json({ contract: data, warning: minimumWageWarning(v) })
}
