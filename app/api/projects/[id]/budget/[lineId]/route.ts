import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { BUDGET_COLUMNS } from '@/lib/invoicing/project-budget'
import { cleanBudgetLine } from '@/lib/invoicing/project-budget-core'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'

export const dynamic = 'force-dynamic'

async function loadLine(projectId: string, lineId: string) {
  const { data } = await createServiceRoleClient()
    .from('project_budget_lines')
    .select('id, company_id, project_id')
    .eq('id', lineId)
    .eq('project_id', projectId)
    .maybeSingle()
  return data as { id: string; company_id: string; project_id: string } | null
}

/** PATCH /api/projects/[id]/budget/[lineId] — zmiana pozycji budżetu. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const { id, lineId } = await params
  const line = await loadLine(id, lineId)
  if (!line) return NextResponse.json({ error: 'Nie znaleziono pozycji budżetu' }, { status: 404 })
  const g = await guardCompany(line.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const fields = cleanBudgetLine(body)
  if (!fields) return NextResponse.json({ error: BUDGET_T.nameRequired }, { status: 400 })
  const { data, error } = await createServiceRoleClient()
    .from('project_budget_lines')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', lineId)
    .select(BUDGET_COLUMNS)
    .single()
  if (error) return dbError(error.message)
  return NextResponse.json({ line: data })
}

/** DELETE /api/projects/[id]/budget/[lineId] — usuwa pozycję (koszty zostają w projekcie). */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const { id, lineId } = await params
  const line = await loadLine(id, lineId)
  if (!line) return NextResponse.json({ error: 'Nie znaleziono pozycji budżetu' }, { status: 404 })
  const g = await guardCompany(line.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('project_budget_lines').delete().eq('id', lineId)
  if (error) return dbError(error.message)
  return NextResponse.json({ ok: true })
}
