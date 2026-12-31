import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import type { Project } from '@/lib/invoicing/projects'
import { isMissingBudgetTable } from '@/lib/invoicing/project-budget'
import { linesFromOffer } from '@/lib/invoicing/project-budget-core'
import { BUDGET_T } from '@/lib/invoicing/project-budget-texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * POST /api/projects/[id]/budget/from-offer — { offer_id, replace } tworzy pozycje budżetu z pozycji oferty
 * i ustawia planowaną sprzedaż = wartość netto oferty. replace = usuwa wcześniejsze pozycje budżetu.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: p } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
  if (!p) return apiError(404, 'project_not_found')
  const project = p as Project
  const g = await guardCompany(project.company_id, 'invoices', undefined, 'projects', true)
  if (g.error) return g.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const offerId = typeof body.offer_id === 'string' ? body.offer_id : ''
  const { data: offer } = await supabase
    .from('sales_offers')
    .select('id, company_id, items, costing, net_total')
    .eq('id', offerId)
    .eq('company_id', project.company_id)
    .maybeSingle()
  if (!offer) return apiError(404, 'offer_not_found')
  const lines = linesFromOffer(offer as { id: string; items: unknown; costing?: unknown })
  if (body.replace === true) {
    const { error } = await supabase.from('project_budget_lines').delete().eq('project_id', id)
    if (error)
      return isMissingBudgetTable(error.message) || /does not exist/.test(error.message)
        ? NextResponse.json({ error: BUDGET_T.needsMigration }, { status: 409 })
        : dbError(error.message)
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
    if (error)
      return isMissingBudgetTable(error.message) || /does not exist/.test(error.message)
        ? NextResponse.json({ error: BUDGET_T.needsMigration }, { status: 409 })
        : dbError(error.message)
  }
  await supabase
    .from('projects')
    .update({
      budget_revenue: Number(offer.net_total) || 0,
      budget_offer_id: offer.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
  return NextResponse.json({ ok: true, added: lines.length })
}
