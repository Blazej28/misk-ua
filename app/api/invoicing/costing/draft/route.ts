import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { MATERIALS_SQL_HINT, loadMaterialsData, materialsMissing } from '@/lib/invoicing/materials-store'
import { materialUnitPrice } from '@/lib/invoicing/materials'
import { loadDepartments } from '@/lib/invoicing/product-departments-server'
import { proposeItemDraft, similarExamples } from '@/lib/invoicing/item-draft-ai'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
export const maxDuration = 90

/**
 * POST /api/invoicing/costing/draft — AI proponuje wycenę pozycji oferty spoza cennika
 * { company_id, name, unit, description? } → nazwa do cennika, dział, materiały ze zużyciem, robocizna.
 * Nic nie zapisuje; wynik trafia do okna wyceny do sprawdzenia.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', false)
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return apiError(403, 'pricing_disabled')
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  if (!name) return NextResponse.json({ error: 'Brak nazwy pozycji' }, { status: 400 })
  const unit = typeof body.unit === 'string' ? body.unit.trim().slice(0, 20) : ''
  const description = typeof body.description === 'string' ? body.description : null

  let data: Awaited<ReturnType<typeof loadMaterialsData>>
  try {
    data = await loadMaterialsData(companyId!)
  } catch (e) {
    const m = (e as Error).message
    return materialsMissing(m) ? NextResponse.json({ error: MATERIALS_SQL_HINT }, { status: 500 }) : dbError(m)
  }
  const supabase = createServiceRoleClient()
  const [{ data: products }, departments] = await Promise.all([
    allRows(
      supabase
        .from('invoice_products')
        .select('name, unit, cost_labor, cost_aux_material, department_id')
        .eq('company_id', companyId!)
        .eq('active', true),
    ),
    loadDepartments(companyId!),
  ])
  const deptName = new Map(departments.map(d => [d.id, d.name]))
  const matName = new Map(data.materials.map(m => [m.id, m.name]))
  const examples = similarExamples(
    name,
    (products ?? []) as {
      name: string
      unit: string
      cost_labor: number | null
      cost_aux_material: number | null
      department_id: string | null
    }[],
  ).map(p => ({
    name: p.name,
    unit: p.unit,
    labor: p.cost_labor == null ? null : Number(p.cost_labor),
    aux: p.cost_aux_material == null ? null : Number(p.cost_aux_material),
    department: p.department_id ? (deptName.get(p.department_id) ?? null) : null,
  }))
  const out = await proposeItemDraft(
    companyId!,
    g.user.id,
    { name, unit, description },
    {
      materials: data.materials.map(m => ({
        id: m.id,
        name: [m.name, m.brand].filter(Boolean).join(' '),
        unit: m.unit,
        unit_price: materialUnitPrice(m),
        category: m.category,
      })),
      kits: data.kits.map(k => ({
        id: k.id,
        name: k.name,
        unit: k.unit,
        items: k.items.map(i => `${matName.get(i.material_id) ?? '?'} ${i.consumption}`).join(', '),
      })),
      examples,
      departments: departments.filter(d => !d.is_fallback).map(d => d.name),
    },
  )
  if ('error' in out) return NextResponse.json({ error: out.error }, { status: 502 })
  const deptId = out.department ? (departments.find(d => d.name === out.department)?.id ?? null) : null
  return NextResponse.json({ draft: { ...out, department_id: deptId } })
}
