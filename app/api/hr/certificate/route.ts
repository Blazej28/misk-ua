import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { sellerSnapshot } from '@/lib/invoicing/invoice-service'
import type { PayRow } from '@/lib/hr/certificate'

export const dynamic = 'force-dynamic'

/** GET ?companyId&employeeId – dane do zaświadczenia: pracownik, umowa, pracodawca i wypłaty z list płac (12 miesięcy). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const employeeId = sp.get('employeeId') ?? ''
  const [{ data: emp }, { data: contracts }] = await Promise.all([
    supabase.from('employees').select('*').eq('id', employeeId).eq('company_id', companyId!).maybeSingle(),
    supabase
      .from('employment_contracts')
      .select(
        'contract_type, start_date, end_date, is_permanent, salary_gross, hours_per_week, is_active, termination_date',
      )
      .eq('employee_id', employeeId)
      .eq('company_id', companyId!)
      .order('start_date', { ascending: false }),
  ])
  if (!emp) return apiError(404, 'employee_not_found')
  const since = new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10)
  const { data: entries } = await supabase
    .from('payroll_entries')
    .select(
      'gross_salary, bonuses, other_earnings, net_salary, payroll_lists!inner(pay_period_start, payment_date, status)',
    )
    .eq('employee_id', employeeId)
    .eq('company_id', companyId!)
    .gte('payroll_lists.pay_period_start', since)
  const pay: PayRow[] = (entries ?? [])
    .map(e => {
      const l = (Array.isArray(e.payroll_lists) ? e.payroll_lists[0] : e.payroll_lists) as {
        pay_period_start: string
      } | null
      return {
        month: (l?.pay_period_start ?? '').slice(0, 7),
        gross: (Number(e.gross_salary) || 0) + (Number(e.bonuses) || 0) + (Number(e.other_earnings) || 0),
        net: Number(e.net_salary) || 0,
      }
    })
    .filter(p => p.month)
  return NextResponse.json(
    { employee: emp, contracts: contracts ?? [], employer: await sellerSnapshot(companyId!), pay },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
