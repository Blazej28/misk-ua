import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import {
  costTotals,
  expenseTotals,
  projectCosts,
  projectExpenses,
  projectFields,
  projectInvoices,
  projectTotals,
  type Project,
} from '@/lib/invoicing/projects'
import { allRows } from '@/lib/supabase/fetch-all'
import { parentError } from '@/lib/projects/parts'

export const dynamic = 'force-dynamic'

/** GET /api/projects?company_id=…[&names=1] — projekty z sumami faktur, wpłat i kaucji (names=1: same nazwy). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, undefined, 'projects')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  // Same nazwy do list wyboru, bez liczenia sum
  if (request.nextUrl.searchParams.get('names') === '1') {
    const { data, error } = await allRows(
      supabase
        .from('projects')
        .select('id, name, parent_id, kind, status, contract_number')
        .eq('company_id', companyId!)
        .order('name'),
    )
    return error ? dbError(error.message) : NextResponse.json({ projects: data ?? [] })
  }
  const { data, error } = await allRows(
    supabase.from('projects').select('*').eq('company_id', companyId!).order('created_at', { ascending: false }),
  )
  if (error) return dbError(error.message)
  // W trakcie na górze, w każdej grupie alfabetycznie
  const projects = ((data ?? []) as Project[]).sort(
    (a, b) =>
      Number(a.status !== 'active') - Number(b.status !== 'active') ||
      a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' }),
  )
  const ids = projects.map(p => p.id)
  const [invoices, costs, expenses] = await Promise.all([projectInvoices(ids), projectCosts(ids), projectExpenses(ids)])
  return NextResponse.json({
    projects: projects.map(p => ({
      ...p,
      totals: projectTotals(invoices.filter(i => i.project_id === p.id)),
      costs: costTotals(costs.filter(c => c.project_id === p.id)),
      expenses: expenseTotals(expenses.filter(e => e.project_id === p.id)),
    })),
  })
}

/** POST /api/projects — body { company_id, name, end_date, reminder_years, reminder_months, retention_percent, … } */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  if (typeof body.name !== 'string' || !body.name.trim())
    return NextResponse.json({ error: 'Podaj nazwę projektu' }, { status: 400 })
  const wrong = await parentError(companyId!, body.parent_id)
  if (wrong) return NextResponse.json({ error: wrong }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('projects')
    .insert({ company_id: companyId, ...projectFields(body), created_by: g.user.id })
    .select('*')
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ project: data })
}
