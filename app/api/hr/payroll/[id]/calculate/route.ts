import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccessForPayroll } from '@/lib/hr/access'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { calculatePayroll, type PayrollAbsenceInput, type PayrollContractType, type PayrollYtd } from '@/lib/hr/payroll-engine'
import { birthFromPesel } from '@/lib/hr/sickness'
import { fpReliefActive } from '@/lib/zus/person-fields'
import { loadPayrollParams } from '@/lib/hr/payroll-params-server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)
const r2 = (n: number) => Math.round(n * 100) / 100
const TYPES: PayrollContractType[] = ['employment_contract', 'civil_law', 'task_order']
const LOCKED = ['approved_by_accountant', 'paid', 'booked', 'archived']

/**
 * POST – nalicza listę płac: dla każdej aktywnej umowy w miesiącu listy liczy pensję, nieobecności,
 * składki, PIT i PPK, a potem zastępuje wpisy listy nowymi (lista zatwierdzona/wypłacona jest zablokowana).
 */
export async function POST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await requireRowCompanyAccess('payroll_lists', id, { permission: 'hr', module: 'hr' })
  if (g.error) return g.error
  const auth = await requireHrAccessForPayroll(id)
  if (auth.error) return auth.error
  const companyId = auth.companyId
  const supabase = createServiceRoleClient()

  const { data: list } = await supabase.from('payroll_lists').select('*').eq('id', id).maybeSingle()
  if (!list) return NextResponse.json({ error: 'Nie znaleziono listy płac' }, { status: 404 })
  if (LOCKED.includes(String(list.status))) return NextResponse.json({ error: 'Lista jest zatwierdzona albo wypłacona – nie można jej przeliczyć' }, { status: 409 })
  const month = String(list.pay_period_start ?? '').slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: 'Lista nie ma okresu' }, { status: 400 })
  const from = `${month}-01`
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()
  const to = `${month}-${String(lastDay).padStart(2, '0')}`
  const year = month.slice(0, 4)

  const { data: contracts, error: cErr } = await supabase
    .from('employment_contracts')
    .select('id, employee_id, contract_type, salary_gross, salary_type, hours_per_week, start_date, end_date, termination_date, is_active')
    .eq('company_id', companyId)
    .lte('start_date', to)
  if (cErr) return NextResponse.json({ error: safeErrorText(cErr?.message) }, { status: 500 })
  const active = (contracts ?? []).filter(c => {
    const end = (c.termination_date as string | null) ?? (c.end_date as string | null)
    return TYPES.includes(c.contract_type as PayrollContractType) && (!end || end >= from) && num(c.salary_gross) > 0
  })
  if (!active.length) return NextResponse.json({ error: 'Brak umów z wynagrodzeniem w tym miesiącu. Dodaj umowy w Kadry → Umowy.' }, { status: 400 })

  const empIds = [...new Set(active.map(c => String(c.employee_id)))]
  const [{ data: emps }, { data: absences }, { data: prevLists }] = await Promise.all([
    supabase.from('employees').select('*').in('id', empIds),
    supabase
      .from('absences')
      .select('employee_id, absence_type, start_date, end_date, amount, paid_by, rsa_code, status')
      .eq('company_id', companyId)
      .in('employee_id', empIds)
      .lte('start_date', to)
      .gte('end_date', from),
    supabase.from('payroll_lists').select('id').eq('company_id', companyId).neq('id', id).gte('pay_period_start', `${year}-01-01`).lt('pay_period_start', from),
  ])
  const prevIds = (prevLists ?? []).map(l => String(l.id))
  const { data: prevEntries } = prevIds.length
    ? await supabase.from('payroll_entries').select('employee_id, gross_salary, social_security, zus_employee, details').in('payroll_list_id', prevIds)
    : { data: [] as Record<string, unknown>[] }

  // premie wpisane na tej liście zostają przy przeliczeniu
  const { data: current } = await supabase.from('payroll_entries').select('contract_id, employee_id, bonuses').eq('payroll_list_id', id)
  const bonusBy = new Map((current ?? []).map(x => [`${x.employee_id}|${x.contract_id ?? ''}`, num(x.bonuses)]))

  const ytdBy = new Map<string, PayrollYtd>()
  for (const e of (prevEntries ?? []) as Record<string, unknown>[]) {
    const k = String(e.employee_id)
    const d = (e.details ?? {}) as Record<string, unknown>
    const y = ytdBy.get(k) ?? { socialBase: 0, taxBase: 0, youthExempt: 0 }
    y.socialBase += num(d.socialBase ?? (num(e.zus_employee) > 0 ? e.gross_salary : 0))
    y.taxBase += num(d.taxBase)
    y.youthExempt += num(d.youthExempt)
    ytdBy.set(k, y)
  }

  const { data: zusSet } = await supabase.from('zus_client_settings').select('accident_rate').eq('company_id', companyId).maybeSingle()
  const accidentRatePct = num(zusSet?.accident_rate) > 0 ? num(zusSet!.accident_rate) : undefined
  const warnings: string[] = []
  const { params: payrollParams, exact } = await loadPayrollParams(supabase, Number(year))
  if (!exact) warnings.push(`Brak parametrów płacowych na ${year} r. – użyto stawek z poprzedniego roku. Sprawdź Ustawienia wynagrodzeń.`)

  const empBy = new Map((emps ?? []).map(e => [String(e.id), e as Record<string, unknown>]))
  const rows: Record<string, unknown>[] = []
  for (const c of active) {
    const e = empBy.get(String(c.employee_id))
    if (!e || e.status === 'terminated') continue
    const name = `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim()
    const abs: PayrollAbsenceInput[] = (absences ?? [])
      .filter(a => String(a.employee_id) === String(e.id) && a.status !== 'rejected' && a.status !== 'cancelled')
      .map(a => ({
        type: String(a.absence_type),
        from: String(a.start_date),
        to: String(a.end_date),
        amount: num(a.amount),
        paidBy: a.paid_by === 'payer' || a.paid_by === 'zus' ? a.paid_by : null,
        rsaCode: (a.rsa_code as string | null) ?? null,
      }))
    const end = (c.termination_date as string | null) ?? (c.end_date as string | null)
    const r = calculatePayroll({
      month,
      accidentRatePct,
      bonus: bonusBy.get(`${e.id}|${c.id}`) ?? 0,
      params: payrollParams,
      ytd: ytdBy.get(String(e.id)) ?? { socialBase: 0, taxBase: 0, youthExempt: 0 },
      absences: c.contract_type === 'employment_contract' ? abs : [],
      employee: {
        id: String(e.id),
        name,
        birthDate: (e.birth_date as string | null)?.slice(0, 10) ?? birthFromPesel(e.pesel as string | null),
        pesel: (e.pesel as string | null) ?? null,
        pit2: e.pit2 !== false,
        ppk: e.ppk === true,
        elevatedCosts: e.elevated_costs === true,
        youthRelief: e.youth_relief !== false,
        student: e.student === true,
        fpRelief: fpReliefActive(e.fp_relief, e.fp_relief_until, month),
      },
      contract: {
        id: String(c.id),
        type: c.contract_type as PayrollContractType,
        salary: num(c.salary_gross),
        salaryType: (c.salary_type as 'monthly' | 'hourly' | 'project-based') ?? 'monthly',
        hoursPerWeek: num(c.hours_per_week) || 40,
        startDate: String(c.start_date).slice(0, 10),
        endDate: end ? end.slice(0, 10) : null,
      },
    })
    for (const w of r.warnings) warnings.push(`${name}: ${w}`)
    rows.push({
      company_id: companyId,
      payroll_list_id: id,
      employee_id: e.id,
      contract_id: c.id,
      contract_type: r.contractType,
      civil_law_type: r.contractType === 'civil_law' ? (e.student === true ? 'student' : 'full_zus') : null,
      gross_salary: r2(r.salary - r.bonus),
      bonuses: r.bonus,
      other_earnings: 0,
      zus_employee: r.socialEmployee,
      social_security: r.socialEmployee,
      zus_employer: r.employerCost,
      zus_ppk: r.ppkEmployee,
      pit_tax: r.pit,
      pit_tax_advanced: r.pit,
      health_insurance: r.health,
      other_deductions: 0,
      net_salary: r.net,
      costs_amount: r.costs,
      status: 'calculated',
      notes: r.lines.map(l => `${l.label}: ${l.amount.toFixed(2)}`).join('\n'),
      details: { ...r, name },
      created_by: auth.access.user.id,
    })
  }

  await supabase.from('payroll_entries').delete().eq('payroll_list_id', id)
  let ins = await supabase.from('payroll_entries').insert(rows).select('id')
  if (ins.error && /details/.test(ins.error.message)) {
    // baza bez kolumny details (migracja 150 nieuruchomiona) – zapis bez szczegółów
    ins = await supabase.from('payroll_entries').insert(rows.map(({ details: _d, ...x }) => x)).select('id')
  }
  if (ins.error) return NextResponse.json({ error: safeErrorText(ins.error?.message) }, { status: 500 })

  const sum = (k: string) => r2(rows.reduce((a, x) => a + num(x[k]), 0))
  const benefits = r2(rows.reduce((a, x) => a + num((x.details as { benefits?: number } | undefined)?.benefits), 0))
  const totals = { total_gross: r2(sum('gross_salary') + sum('bonuses') + benefits), total_net: sum('net_salary'), total_company_contributions: sum('zus_employer') }
  await supabase.from('payroll_lists').update({ ...totals, status: 'calculated', updated_at: new Date().toISOString() }).eq('id', id)
  await supabase.from('payroll_audit_log').insert([
    { company_id: companyId, payroll_list_id: id, action: 'calculated', entity_type: 'payroll_list', changes: { entries: rows.length, ...totals }, changed_by: auth.access.user.id },
  ])

  return NextResponse.json({ entries: rows.length, totals, warnings })
}
