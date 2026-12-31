import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import type { Project } from '@/lib/invoicing/projects'
import { isMissingBudgetTable, loadBudget, BUDGET_COLUMNS } from '@/lib/invoicing/project-budget'
import { amountOrNull, cleanBudgetLine } from '@/lib/invoicing/project-budget-core'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

async function loadProject(id: string) {
  const { data } = await createServiceRoleClient().from('projects').select('*').eq('id', id).maybeSingle()
  return data as (Project & { budget_revenue?: number | null }) | null
}

const migrationError = () =>
  NextResponse.json({ error: BUDGET_T.needsMigration, needsMigration: true }, { status: 409 })

/** GET /api/projects/[id]/budget — pozycje budżetu z wykonaniem, plan sprzedaży, kategorie, zakresy i oferty. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, undefined, undefined, 'projects')
  if (g.error) return g.error
  // Dziennik budowy tylko dla osób z dostępem do „Pracownicy na budowach” (jak na karcie projektu)
  const withJournal = !(await guardCompany(p.company_id, undefined, 'site_workers', 'site_workers')).error
  try {
    return NextResponse.json(await loadBudget(p, { withJournal }))
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST /api/projects/[id]/budget — nowa pozycja { name, source, category_id, scope_id, planned_amount, actual_manual, quantity, unit, notes }. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = cleanBudgetLine(body)
  if (!fields) return NextResponse.json({ error: BUDGET_T.nameRequired }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: last } = await supabase
    .from('project_budget_lines')
    .select('sort_order')
    .eq('project_id', id)
    .order('sort_order', { ascending: false })
    .limit(1)
  const sort_order = ((last?.[0]?.sort_order as number | undefined) ?? -1) + 1
  const { data, error } = await supabase
    .from('project_budget_lines')
    .insert({ ...fields, project_id: id, company_id: p.company_id, sort_order, created_by: g.user.id })
    .select(BUDGET_COLUMNS)
    .single()
  if (error)
    return isMissingBudgetTable(error.message) || /does not exist/.test(error.message)
      ? migrationError()
      : dbError(error.message)
  return NextResponse.json({ line: data })
}

/** PUT /api/projects/[id]/budget — plan sprzedaży { budget_revenue } (puste = brak planu). */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const v = amountOrNull(body.budget_revenue)
  const { error } = await createServiceRoleClient()
    .from('projects')
    .update({ budget_revenue: v !== null && v >= 0 ? v : null, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (error) return isMissingBudgetTable(error.message) ? migrationError() : dbError(error.message)
  return NextResponse.json({ ok: true })
}
