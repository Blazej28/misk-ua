import { PL_SICK_PAY_ENABLED } from '@/lib/country/ua/pl-only'
import { apiError } from '@/lib/http/api-errors'
import { NextResponse, NextRequest } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'
import { BREAK_CODES } from '@/lib/hr/sickness'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * GET /api/hr/absences
 * Get absences/leaves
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

    let query = supabase.from('absences').select(`
        *,
        employee:employees(first_name, last_name)
      `)

    query = query.eq('company_id', companyId!)

    const { data, error } = await allRows(query.order('start_date', { ascending: false }))

    if (error) throw error

    return NextResponse.json(data || [])
  } catch (error) {
    console.error('Error:', error)
    return apiError(500, 'server')
  }
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const TYPES = [
  'vacation',
  'sick_leave',
  'unpaid',
  'parental',
  'sabbatical',
  'other',
  'unexcused',
  'excused_unpaid',
  'maternity',
  'paternity',
  'care',
  'childcare_leave',
]
const num = (v: unknown) =>
  v === null || v === undefined || v === ''
    ? null
    : Number.isFinite(Number(v))
      ? Math.round(Number(v) * 100) / 100
      : null
const daysOf = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1

/**
 * POST /api/hr/absences
 * Nowa nieobecność. Zwolnienie lekarskie przychodzi w częściach (wynagrodzenie chorobowe 331, zasiłek 313/314),
 * każda część to osobny wiersz z kodem do raportu RSA, kwotą i datą wypłaty.
 */
export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}))
  const companyId = String(body?.company_id ?? '')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const user = auth.access.user
  const supabase = createServiceRoleClient()
  const employeeId = String(body.employee_id ?? '')
  const { data: emp } = await supabase
    .from('employees')
    .select('id')
    .eq('id', employeeId)
    .eq('company_id', companyId)
    .maybeSingle()
  if (!emp) return jsonError(400, 'Wybierz pracownika')
  const type = TYPES.includes(body.absence_type) ? String(body.absence_type) : 'other'
  const common = {
    company_id: companyId,
    employee_id: employeeId,
    absence_type: type,
    status: 'approved',
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 1000) : null,
    zla_number: typeof body.zla_number === 'string' ? body.zla_number.trim().slice(0, 40) || null : null,
    zla_letter: /^[A-E]$/.test(String(body.zla_letter ?? '')) ? String(body.zla_letter) : null,
    sick_cause: typeof body.sick_cause === 'string' ? body.sick_cause.slice(0, 30) : null,
    created_by: user.id,
  }
  const rows: Record<string, unknown>[] = []
  if (PL_SICK_PAY_ENABLED && Array.isArray(body.parts) && body.parts.length) {
    for (const p of body.parts.slice(0, 10)) {
      if (!DATE.test(p.from) || !DATE.test(p.to) || p.to < p.from)
        return jsonError(400, 'Nieprawidłowe daty części zwolnienia')
      if (!/^\d{3}$/.test(String(p.code ?? ''))) return jsonError(400, 'Nieprawidłowy kod świadczenia')
      const paidBy = p.paidBy === 'payer' ? 'payer' : p.paidBy === 'zus' ? 'zus' : null
      if (paidBy === 'payer' && !DATE.test(String(p.paidOn ?? '')))
        return jsonError(400, 'Podaj datę wypłaty świadczenia')
      rows.push({
        ...common,
        start_date: p.from,
        end_date: p.to,
        days_count: daysOf(p.from, p.to),
        rsa_code: String(p.code),
        pay_rate: num(p.rate),
        benefit_base: num(body.benefit_base),
        amount: num(p.amount),
        paid_by: paidBy,
        paid_on: paidBy === 'payer' ? p.paidOn : null,
      })
    }
  } else {
    const from = String(body.start_date ?? '')
    const to = String(body.end_date ?? '')
    if (!DATE.test(from) || !DATE.test(to) || to < from) return jsonError(400, 'Podaj poprawne daty od–do')
    // przerwy w opłacaniu składek do raportu RSA
    const rsa = PL_SICK_PAY_ENABLED ? (BREAK_CODES[type] ?? null) : null
    rows.push({ ...common, start_date: from, end_date: to, days_count: daysOf(from, to), rsa_code: rsa })
  }
  const { data, error } = await supabase.from('absences').insert(rows).select()
  if (error) return jsonError(500, error.message)
  return NextResponse.json(data)
}

/** DELETE /api/hr/absences?id&companyId */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const { error } = await createServiceRoleClient()
    .from('absences')
    .delete()
    .eq('id', sp.get('id') ?? '')
    .eq('company_id', companyId!)
  if (error) return jsonError(safeErrorStatus(error.message), safeErrorText(error.message))
  return NextResponse.json({ ok: true })
}
