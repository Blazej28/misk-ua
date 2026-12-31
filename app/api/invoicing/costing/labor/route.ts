import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { proposeLabor } from '@/lib/invoicing/labor-ai'
import { MATERIALS_SQL_HINT, materialsMissing } from '@/lib/invoicing/materials-store'

export const dynamic = 'force-dynamic'
export const maxDuration = 90

/**
 * POST /api/invoicing/costing/labor — AI proponuje robociznę dla aktywnych pozycji cennika bez robocizny.
 * Propozycje zapisują się z flagą cost_labor_proposal (czerwone, do zatwierdzenia); cena netto pozycji się nie zmienia.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return apiError(403, 'pricing_disabled')
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('invoice_products')
    .select('id, name, unit, category, cost_labor, active')
    .eq('company_id', companyId!)
    .eq('active', true)
    .limit(500)
  if (error) return dbError(error.message)
  const rows = data ?? []
  const todo = rows.filter(p => p.cost_labor === null).slice(0, 40)
  if (!todo.length) return NextResponse.json({ proposed: 0, message: 'Wszystkie aktywne pozycje mają robociznę' })
  const examples = rows
    .filter(p => p.cost_labor !== null)
    .map(p => ({ name: p.name as string, unit: p.unit as string, labor: Number(p.cost_labor) }))
  const out = await proposeLabor(
    companyId!,
    todo as { id: string; name: string; unit: string; category: string | null }[],
    examples,
  )
  if ('error' in out) return NextResponse.json({ error: out.error }, { status: 502 })
  for (const p of out) {
    const { error: ue } = await supabase
      .from('invoice_products')
      .update({
        cost_labor: p.labor,
        cost_labor_proposal: true,
        cost_labor_note: p.note,
        updated_at: new Date().toISOString(),
      })
      .eq('id', p.id)
      .eq('company_id', companyId!)
      .is('cost_labor', null)
    if (ue)
      return materialsMissing(ue.message)
        ? NextResponse.json({ error: MATERIALS_SQL_HINT }, { status: 500 })
        : dbError(ue.message)
  }
  return NextResponse.json({ proposed: out.length, skipped: todo.length - out.length })
}
