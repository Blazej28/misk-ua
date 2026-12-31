import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { isMissingTable } from '@/lib/db-missing'
import { migration160Error } from '@/lib/db-missing-160'
import { isFemale } from '@/lib/hr/certificate'
import { clamp, fullTimePay, payGapReport, type Valuation } from '@/lib/hr/pay-transparency'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const money = (v: unknown) => {
  const n = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

/** GET ?companyId – wartościowanie stanowisk i analiza luki płacowej z aktywnych umów o pracę. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [vals, { data: emps }, { data: contracts }] = await Promise.all([
    supabase.from('job_valuations').select('*').eq('company_id', companyId!).order('position'),
    supabase.from('employees').select('id, position, pesel, status').eq('company_id', companyId!),
    allRows(
      supabase
        .from('employment_contracts')
        .select('employee_id, salary_gross, hours_per_week, is_active, contract_type')
        .eq('company_id', companyId!)
        .eq('is_active', true),
    ),
  ])
  if (vals.error && !isMissingTable(vals.error)) return migration160Error(vals.error)!
  const valuations = (vals.data ?? []) as (Valuation & { id: string; notes: string | null })[]
  const empById = new Map((emps ?? []).map(e => [String(e.id), e]))
  const seen = new Set<string>()
  const rows = (contracts ?? [])
    .filter(
      c =>
        Number(c.salary_gross) > 0 &&
        empById.has(String(c.employee_id)) &&
        !seen.has(String(c.employee_id)) &&
        seen.add(String(c.employee_id)),
    )
    .map(c => {
      const e = empById.get(String(c.employee_id))!
      return {
        position: (e.position as string | null) ?? null,
        female: isFemale(e.pesel as string | null),
        pay: fullTimePay(Number(c.salary_gross), c.hours_per_week as number | null),
      }
    })
  const positions = [...new Set((emps ?? []).map(e => String(e.position ?? '').trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pl'),
  )
  return NextResponse.json(
    { valuations, positions, report: payGapReport(rows, valuations), employees: rows.length, missing: !!vals.error },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST { company_id, position, skills, effort, responsibility, conditions, pay_from, pay_to, notes } – zapis wartościowania stanowiska. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(b.company_id ?? '')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const position = String(b.position ?? '')
    .trim()
    .slice(0, 120)
  if (!position) return NextResponse.json({ error: 'Podaj nazwę stanowiska' }, { status: 400 })
  const payFrom = money(b.pay_from)
  const payTo = money(b.pay_to)
  if (payFrom && payTo && payFrom > payTo)
    return NextResponse.json({ error: 'Dolna granica widełek jest wyższa niż górna' }, { status: 400 })
  const { error } = await createServiceRoleClient()
    .from('job_valuations')
    .upsert(
      {
        company_id: companyId,
        position,
        skills: clamp(b.skills),
        effort: clamp(b.effort),
        responsibility: clamp(b.responsibility),
        conditions: clamp(b.conditions),
        pay_from: payFrom,
        pay_to: payTo,
        notes:
          String(b.notes ?? '')
            .trim()
            .slice(0, 1000) || null,
        updated_by: auth.access.user.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'company_id,position' },
    )
  if (error) return migration160Error(error)!
  return NextResponse.json({ ok: true })
}

/** DELETE ?companyId&id – usunięcie wartościowania stanowiska. */
export async function DELETE(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('companyId')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const { error } = await createServiceRoleClient()
    .from('job_valuations')
    .delete()
    .eq('company_id', companyId!)
    .eq('id', sp.get('id') ?? '')
  if (error) return migration160Error(error)!
  return NextResponse.json({ ok: true })
}
