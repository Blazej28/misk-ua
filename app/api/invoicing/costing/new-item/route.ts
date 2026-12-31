import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse, after } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { catalogPrice } from '@/lib/invoicing/costing'
import { cleanKit, kitCost } from '@/lib/invoicing/materials'
import { MATERIALS_SQL_HINT, loadMaterialsData, materialsMissing } from '@/lib/invoicing/materials-store'
import { classifyProductDepartments } from '@/lib/invoicing/product-departments-server'
import { saveSynonym } from '@/lib/invoicing/offer-synonyms'
import { departmentBelongs, productFromBody, withoutNewColumns } from '../../products/shared'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const r4 = (x: number) => Math.round(x * 10000) / 10000

/**
 * POST /api/invoicing/costing/new-item — nowa pozycja cennika z wyceny zrobionej w ofercie.
 * { company_id, name, unit, vat_rate, department_id, department_ai, base_manual, labor, labor_note,
 *   kit_id (gotowy zestaw bez zmian) albo items (skład materiałów → nowy zestaw), phrase (treść punktu z zapytania) }
 * Materiał pomocniczy i podstawowy liczą się z zestawu (zużycie × ceny materiałów), cena netto ze wzoru kalkulacji firmy.
 * Sformułowanie z zapytania zapamiętuje się przy nowej pozycji, więc kolejne zapytania trafią w nią same.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'invoices', undefined, 'offers', true)
  if (g.error) return g.error
  const settings = await loadCostingSettings(companyId!)
  if (!settings) return apiError(403, 'pricing_disabled')
  const supabase = createServiceRoleClient()
  const fail = (m: string) =>
    materialsMissing(m) ? NextResponse.json({ error: MATERIALS_SQL_HINT }, { status: 500 }) : dbError(m)

  const parsed = productFromBody(
    { name: body.name, unit: body.unit, vat_rate: body.vat_rate ?? DEFAULT_VAT, net_price: '0', kind: 'service' },
    true,
  )
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const deptId = typeof body.department_id === 'string' && body.department_id ? body.department_id : null
  if (deptId && !/^[0-9a-f-]{36}$/i.test(deptId)) return apiError(400, 'unknown_department')
  if (!(await departmentBelongs(supabase, companyId!, deptId))) return apiError(400, 'unknown_department')

  const num = (v: unknown) => {
    if (v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null
    const x = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'))
    return Number.isFinite(x) && x >= 0 ? x : NaN
  }
  const labor = num(body.labor)
  const baseManual = num(body.base_manual)
  if (Number.isNaN(labor) || Number.isNaN(baseManual))
    return NextResponse.json({ error: 'Kwoty muszą być liczbami nieujemnymi' }, { status: 400 })

  let data: Awaited<ReturnType<typeof loadMaterialsData>>
  try {
    data = await loadMaterialsData(companyId!)
  } catch (e) {
    return fail(safeErrorText((e as Error).message))
  }

  // Zestaw: gotowy (bez zmian) albo nowy ze składu wpisanego w oknie wyceny
  let kitId: string | null = null
  let createdKit: string | null = null
  let cost = { aux: 0, base: 0, hasBase: false }
  const existing =
    typeof body.kit_id === 'string' && body.kit_id ? data.kits.find(k => k.id === body.kit_id) : undefined
  if (body.kit_id && !existing) return NextResponse.json({ error: 'Nieznany zestaw materiałów' }, { status: 400 })
  if (existing) {
    const c = kitCost(existing, data.materials)
    kitId = existing.id
    cost = { aux: c.aux, base: c.base, hasBase: existing.items.some(i => i.role === 'base') }
  } else if (Array.isArray(body.items) && body.items.length) {
    const kit = cleanKit(
      {
        name: parsed.row.name,
        unit: parsed.row.unit,
        category: body.department_name ?? null,
        note: 'Utworzony z wyceny pozycji w ofercie',
        items: body.items,
      },
      new Set(data.materials.map(m => m.id)),
    )
    if ('error' in kit) return NextResponse.json({ error: kit.error }, { status: 400 })
    if (kit.items.length) {
      const { data: row, error } = await supabase
        .from('costing_kits')
        .insert({ ...kit.row, company_id: companyId, updated_by: g.user.id })
        .select('id')
        .single()
      if (error) return fail(error.message)
      kitId = createdKit = row.id as string
      const { error: ie } = await supabase
        .from('costing_kit_items')
        .insert(kit.items.map((it, i) => ({ ...it, kit_id: kitId, sort: i + 1 })))
      if (ie) {
        await supabase.from('costing_kits').delete().eq('id', kitId)
        return fail(ie.message)
      }
      const c = kitCost({ items: kit.items }, data.materials)
      cost = { aux: c.aux, base: c.base, hasBase: kit.items.some(i => i.role === 'base') }
    }
  }

  // Materiał podstawowy: z zestawu (składniki „base”) albo wpisany ręcznie (np. płytki); jedno albo drugie,
  // bo przeliczenie cennika po zmianie cen materiałów nadpisuje podstawowy wartością z zestawu
  const costBase = cost.hasBase ? cost.base : baseManual
  const row: Record<string, unknown> = {
    ...parsed.row,
    company_id: companyId,
    cost_aux_material: kitId ? r4(cost.aux) : null,
    cost_base_material: costBase === null ? null : r4(costBase),
    cost_labor: labor,
    kit_id: kitId,
    department_id: deptId,
    department_ai: !!deptId && body.department_ai === true,
    cost_labor_proposal: false,
    cost_labor_note:
      typeof body.labor_note === 'string' && body.labor_note.trim() ? body.labor_note.trim().slice(0, 1000) : null,
  }
  if (row.cost_aux_material === null && costBase === null && labor === null) {
    if (createdKit) await supabase.from('costing_kits').delete().eq('id', createdKit)
    return NextResponse.json({ error: 'Wpisz robociznę albo dodaj materiały' }, { status: 400 })
  }
  row.net_price = catalogPrice(
    row as { cost_base_material: number | null; cost_aux_material: number | null; cost_labor: number | null },
    settings,
  )

  const { data: product, error } = await withoutNewColumns(row, r =>
    supabase.from('invoice_products').insert(r).select().single(),
  )
  if (error) {
    if (createdKit) await supabase.from('costing_kits').delete().eq('id', createdKit)
    return dbError(error.message)
  }
  // Bez działu: AI dobierze go po zapisie (tylko w firmach z działami)
  if (product && !product.department_id)
    after(() =>
      classifyProductDepartments(companyId!, { productIds: [product.id], userId: g.user.id }).catch(() => undefined),
    )
  const phrase = typeof body.phrase === 'string' ? body.phrase.trim() : ''
  let remembered = false
  if (phrase) {
    const s = await saveSynonym(companyId!, product.id as string, phrase, g.user.id).catch(() => ({ error: 'x' }))
    remembered = !('error' in s)
  }
  return NextResponse.json({ product, kit_id: kitId, kit_created: !!createdKit, remembered })
}
