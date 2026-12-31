import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { vacationBalance } from '@/lib/hr/vacation'

export const dynamic = 'force-dynamic'

/** GET ?companyId=&year= – wymiar, zaległy, wykorzystany, zaplanowany i pozostały urlop każdego pracownika na etacie. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { permission: 'hr', module: 'hr' })
  if (g.error) return g.error
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const year = Number(request.nextUrl.searchParams.get('year')) || new Date().getFullYear()
  const supabase = createServiceRoleClient()

  const { data: contracts } = await supabase
    .from('employment_contracts')
    .select('employee_id, start_date, end_date, termination_date, hours_per_week')
    .eq('company_id', companyId!)
    .eq('contract_type', 'employment_contract')
  const byEmp = new Map<string, { from: string; to: string | null; fte: number }>()
  for (const c of contracts ?? []) {
    const k = String(c.employee_id)
    const end = ((c.termination_date as string | null) ?? (c.end_date as string | null))?.slice(0, 10) ?? null
    const cur = byEmp.get(k)
    const fte = Number(c.hours_per_week) > 0 ? Math.min(1, Number(c.hours_per_week) / 40) : 1
    if (!cur) byEmp.set(k, { from: String(c.start_date).slice(0, 10), to: end, fte })
    else {
      const later = String(c.start_date) > cur.from
      byEmp.set(k, {
        from: String(c.start_date) < cur.from ? String(c.start_date).slice(0, 10) : cur.from,
        to: cur.to === null || end === null ? null : end > cur.to ? end : cur.to,
        fte: later ? fte : cur.fte,
      })
    }
  }
  const ids = [...byEmp.keys()]
  if (!ids.length) return NextResponse.json({ year, rows: [] })

  const [{ data: emps }, { data: periods }, { data: absences }] = await Promise.all([
    supabase.from('employees').select('*').in('id', ids),
    supabase.from('insurance_periods').select('employee_id, date_from, date_to').in('employee_id', ids),
    supabase
      .from('absences')
      .select('employee_id, start_date, end_date, status')
      .eq('company_id', companyId!)
      .eq('absence_type', 'vacation')
      .in('employee_id', ids)
      .gte('end_date', `${year - 1}-01-01`)
      .lte('start_date', `${year}-12-31`),
  ])

  const rows = (emps ?? [])
    .filter(e => e.status !== 'terminated' || (byEmp.get(String(e.id))?.to ?? '9999') >= `${year}-01-01`)
    .map(e => {
      const c = byEmp.get(String(e.id))!
      const hire = c.from
      const r = vacationBalance({
        year,
        hireDate: hire,
        endDate: c.to,
        fte: c.fte,
        education: (e.education as string | null) ?? null,
        // okresy przed zatrudnieniem u tego pracodawcy
        priorPeriods: (periods ?? [])
          .filter(p => String(p.employee_id) === String(e.id) && String(p.date_from) < hire)
          .map(p => ({
            from: String(p.date_from),
            to: p.date_to && String(p.date_to) < hire ? String(p.date_to) : null,
          }))
          .map(p => ({
            from: p.from,
            to: p.to ?? new Date(new Date(`${hire}T00:00:00Z`).getTime() - 86_400_000).toISOString().slice(0, 10),
          })),
        vacations: (absences ?? [])
          .filter(a => String(a.employee_id) === String(e.id) && a.status !== 'rejected' && a.status !== 'cancelled')
          .map(a => ({ from: String(a.start_date), to: String(a.end_date) })),
      })
      return { employee_id: e.id, name: `${e.first_name ?? ''} ${e.last_name ?? ''}`.trim(), ...r }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  return NextResponse.json({ year, rows })
}
