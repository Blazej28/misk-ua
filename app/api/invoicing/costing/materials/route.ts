import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { loadCostingSettings } from '@/lib/invoicing/costing-store'
import { cleanKit, cleanMaterial } from '@/lib/invoicing/materials'
import {
  MATERIALS_SQL_HINT,
  createKitProducts,
  loadMaterialsData,
  materialsMissing,
} from '@/lib/invoicing/materials-store'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/costing/materials?company_id=… — materiały i zestawy (zakładka „Zużycie materiałów”). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, 'invoices', 'offers')
  if (g.error) return g.error
  if (!(await loadCostingSettings(companyId!))) return NextResponse.json({ enabled: false, materials: [], kits: [] })
  try {
    return NextResponse.json({ enabled: true, ...(await loadMaterialsData(companyId!)) })
  } catch (e) {
    const m = (e as Error).message
    return materialsMissing(m)
      ? NextResponse.json({ enabled: true, materials: [], kits: [], setup: MATERIALS_SQL_HINT })
      : dbError(m)
  }
}

/** POST /api/invoicing/costing/materials — nowy materiał (type=material), zestaw (type=kit, z items) albo pozycje cennika z zestawów (type=to_pricelist, kit_ids). */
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

  if (body.type === 'to_pricelist') {
    const ids = Array.isArray(body.kit_ids)
      ? body.kit_ids.filter((x): x is string => typeof x === 'string').slice(0, 500)
      : undefined
    try {
      return NextResponse.json({ created: await createKitProducts(companyId!, settings, ids) })
    } catch (e) {
      return fail(safeErrorText((e as Error).message))
    }
  }

  if (body.type === 'kit') {
    const { data: mats, error: me } = await allRows(
      supabase.from('costing_materials').select('id').eq('company_id', companyId!),
    )
    if (me) return fail(me.message)
    const parsed = cleanKit(body, new Set((mats ?? []).map(m => m.id as string)))
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    const { data: kit, error } = await supabase
      .from('costing_kits')
      .insert({ ...parsed.row, company_id: companyId, updated_by: g.user.id })
      .select()
      .single()
    if (error) return fail(error.message)
    if (parsed.items.length) {
      const { error: ie } = await supabase
        .from('costing_kit_items')
        .insert(parsed.items.map((it, i) => ({ ...it, kit_id: kit.id, sort: i + 1 })))
      if (ie) return fail(ie.message)
    }
    return NextResponse.json({ kit })
  }

  const parsed = cleanMaterial(body)
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
  const { data, error } = await supabase
    .from('costing_materials')
    .insert({ ...parsed.row, company_id: companyId, updated_by: g.user.id })
    .select()
    .single()
  if (error) return fail(error.message)
  return NextResponse.json({ material: data })
}
