import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import type { Project } from '@/lib/invoicing/projects'
import { budgetLines } from '@/lib/invoicing/project-budget'
import { amountOrNull, copyLines } from '@/lib/invoicing/project-budget-core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/projects/[id]/budget/copy — { source_project_id, scale_pct, start_date, replace }
 * kopiuje pozycje budżetu z innego projektu tej samej firmy (plan × procent, terminy przesunięte na start_date).
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const srcId = typeof body.source_project_id === 'string' ? body.source_project_id : ''
  const [{ data: p }, { data: src }] = await Promise.all([
    supabase.from('projects').select('*').eq('id', id).maybeSingle(),
    supabase.from('projects').select('id, company_id').eq('id', srcId).maybeSingle(),
  ])
  if (!p) return apiError(404, 'project_not_found')
  const project = p as Project
  if (!src || src.company_id !== project.company_id || src.id === id)
    return NextResponse.json({ error: 'Nie znaleziono projektu do skopiowania' }, { status: 404 })
  const g = await guardCompany(project.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const scale = amountOrNull(body.scale_pct)
  const startDate =
    typeof body.start_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.start_date) ? body.start_date : null
  try {
    const lines = copyLines(await budgetLines(srcId), {
      scalePct: scale !== null && scale > 0 ? scale : 100,
      startDate,
    })
    if (body.replace === true) {
      const { error } = await supabase.from('project_budget_lines').delete().eq('project_id', id)
      if (error) return dbError(error.message)
    }
    const { data: last } = await supabase
      .from('project_budget_lines')
      .select('sort_order')
      .eq('project_id', id)
      .order('sort_order', { ascending: false })
      .limit(1)
    const start = body.replace === true ? 0 : ((last?.[0]?.sort_order as number | undefined) ?? -1) + 1
    if (lines.length) {
      const { error } = await supabase.from('project_budget_lines').insert(
        lines.map(l => ({
          ...l,
          sort_order: start + l.sort_order,
          project_id: id,
          company_id: project.company_id,
          created_by: g.user.id,
        })),
      )
      if (error) return dbError(error.message)
    }
    return NextResponse.json({ ok: true, added: lines.length })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
