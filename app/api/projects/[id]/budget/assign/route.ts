import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadProject } from '@/lib/construction/server'
import { isMissingConstruction } from '@/lib/construction/budget-store'
import { ASSIGN_T } from '@/lib/construction/texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const KEY = /^(inv|line|exp):[0-9a-f-]{36}$/i

/** PUT /api/projects/[id]/budget/assign — { cost_key, line_id } przypina koszt do pozycji budżetu; line_id = null odpina. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const p = await loadProject(id)
  if (!p) return apiError(404, 'project_not_found')
  const g = await guardCompany(p.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as { cost_key?: unknown; line_id?: unknown }
  const key = typeof body.cost_key === 'string' && KEY.test(body.cost_key) ? body.cost_key : null
  if (!key) return NextResponse.json({ error: 'Nieprawidłowy koszt' }, { status: 400 })
  const db = createServiceRoleClient()
  if (body.line_id === null || body.line_id === '' || body.line_id === undefined) {
    const { error } = await db.from('project_budget_assignments').delete().eq('project_id', id).eq('cost_key', key)
    if (error)
      return isMissingConstruction(error.message) || /does not exist/i.test(error.message)
        ? NextResponse.json({ error: ASSIGN_T.needsMigration }, { status: 409 })
        : dbError(error.message)
    return NextResponse.json({ ok: true })
  }
  const lineId = String(body.line_id)
  const { data: line } = await db
    .from('project_budget_lines')
    .select('id')
    .eq('id', lineId)
    .eq('project_id', id)
    .maybeSingle()
  if (!line) return NextResponse.json({ error: 'Nie znaleziono pozycji budżetu' }, { status: 404 })
  const { error } = await db
    .from('project_budget_assignments')
    .upsert(
      { project_id: id, company_id: p.company_id, line_id: lineId, cost_key: key, created_by: g.user.id },
      { onConflict: 'project_id,cost_key' },
    )
  if (error)
    return isMissingConstruction(error.message) || /does not exist/i.test(error.message)
      ? NextResponse.json({ error: ASSIGN_T.needsMigration }, { status: 409 })
      : dbError(error.message)
  return NextResponse.json({ ok: true })
}
