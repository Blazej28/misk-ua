import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { catalogPrice, type OfferCosting } from './costing'
import { kitCost, type CostingKit, type CostingKitItem, type CostingMaterial } from './materials'
import { kitLaborProposal } from './kit-labor'
import { allRows } from '@/lib/supabase/fetch-all'

export const materialsMissing = (m: string) =>
  /costing_materials|costing_kits|costing_kit_items|kit_id|cost_labor_proposal/.test(m) &&
  /does not exist|schema cache|Could not find/i.test(m)
export const MATERIALS_SQL_HINT = 'Brak tabel w bazie – migracje bazy jeszcze się nie wykonały'

/** Materiały i zestawy firmy (zestawy ze składnikami). */
export async function loadMaterialsData(
  companyId: string,
): Promise<{ materials: CostingMaterial[]; kits: CostingKit[] }> {
  const supabase = createServiceRoleClient()
  const [m, k] = await Promise.all([
    allRows(
      supabase
        .from('costing_materials')
        .select('*')
        .eq('company_id', companyId)
        .order('category')
        .order('sort')
        .order('name'),
    ),
    allRows(
      supabase
        .from('costing_kits')
        .select('*, costing_kit_items(*)')
        .eq('company_id', companyId)
        .order('category')
        .order('sort')
        .order('name'),
    ),
  ])
  if (m.error) throw new Error(m.error.message)
  if (k.error) throw new Error(k.error.message)
  const materials = (m.data ?? []).map(r => ({
    ...r,
    package_qty: Number(r.package_qty),
    price_net: Number(r.price_net),
  })) as CostingMaterial[]
  const kits = (k.data ?? []).map(r => {
    const { costing_kit_items: items, ...kit } = r as Record<string, unknown> & {
      costing_kit_items: (CostingKitItem & { sort: number })[]
    }
    return {
      ...kit,
      items: [...(items ?? [])]
        .sort((a, b) => a.sort - b.sort)
        .map(i => ({ ...i, consumption: Number(i.consumption), reserve_pct: Number(i.reserve_pct) })),
    } as unknown as CostingKit
  })
  return { materials, kits }
}

/**
 * Przelicza pozycje cennika z przypisanym zestawem: materiał pomocniczy (i podstawowy, gdy zestaw ma składniki „base”)
 * z zestawu, cena netto ze wzoru. Pozycje z niezatwierdzoną robocizną (propozycja AI) zachowują dotychczasową cenę.
 */
export async function recomputeKitProducts(
  companyId: string,
  settings: OfferCosting,
  onlyKitId?: string,
): Promise<number> {
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('invoice_products')
    .select('id, kit_id, net_price, cost_base_material, cost_aux_material, cost_labor, cost_labor_proposal')
    .eq('company_id', companyId)
    .not('kit_id', 'is', null)
  if (onlyKitId) q = q.eq('kit_id', onlyKitId)
  const { data: products, error } = await allRows(q)
  if (error) throw new Error(error.message)
  if (!products?.length) return 0
  const { materials, kits } = await loadMaterialsData(companyId)
  const byId = new Map(kits.map(k => [k.id, k]))
  let changed = 0
  for (const p of products) {
    const kit = byId.get(p.kit_id as string)
    if (!kit) continue
    const c = kitCost(kit, materials)
    const hasBase = kit.items.some(i => i.role === 'base')
    const next = {
      cost_aux_material: c.aux,
      cost_base_material: hasBase ? c.base : p.cost_base_material,
    }
    const price = p.cost_labor_proposal ? Number(p.net_price) : catalogPrice({ ...p, ...next }, settings)
    if (
      Number(p.cost_aux_material) === next.cost_aux_material &&
      Number(p.cost_base_material ?? 0) === Number(next.cost_base_material ?? 0) &&
      Number(p.net_price) === price
    )
      continue
    const { error: ue } = await supabase
      .from('invoice_products')
      .update({ ...next, net_price: price, updated_at: new Date().toISOString() })
      .eq('id', p.id)
    if (ue) throw new Error(ue.message)
    changed++
  }
  return changed
}

/**
 * Dodaje do cennika usług pozycje dla zestawów, które jeszcze nie mają pozycji (albo dla podanych zestawów).
 * Nazwa, j.m. i kategoria z zestawu; materiały z zestawu; robocizna jako propozycja (Rigips: stawka typowa, inne: puste, do uzupełnienia).
 */
export async function createKitProducts(companyId: string, settings: OfferCosting, kitIds?: string[]): Promise<number> {
  const supabase = createServiceRoleClient()
  const { materials, kits } = await loadMaterialsData(companyId)
  const { data: linked, error } = await allRows(
    supabase.from('invoice_products').select('kit_id').eq('company_id', companyId).not('kit_id', 'is', null),
  )
  if (error) throw new Error(error.message)
  const has = new Set((linked ?? []).map(p => p.kit_id as string))
  const want = kitIds?.length ? new Set(kitIds) : null
  const now = new Date().toISOString()
  const rows = kits
    .filter(k => !has.has(k.id) && (!want || want.has(k.id)))
    .map(k => {
      const c = kitCost(k, materials)
      const hasBase = k.items.some(i => i.role === 'base')
      const lab = kitLaborProposal(k.name, k.category)
      const costs = {
        cost_base_material: hasBase ? c.base : 0,
        cost_aux_material: c.aux,
        cost_labor: lab?.labor ?? null,
      }
      return {
        company_id: companyId,
        name: k.name.slice(0, 300),
        kind: 'service',
        unit: k.unit,
        category: k.category,
        currency: 'UAH',
        vat_rate: DEFAULT_VAT,
        active: true,
        kit_id: k.id,
        ...costs,
        cost_labor_proposal: !!lab,
        cost_labor_note: lab?.note ?? null,
        net_price: catalogPrice(costs, settings),
        created_at: now,
        updated_at: now,
      }
    })
  for (let i = 0; i < rows.length; i += 200) {
    const { error: ie } = await supabase.from('invoice_products').insert(rows.slice(i, i + 200))
    if (ie) throw new Error(ie.message)
  }
  return rows.length
}
