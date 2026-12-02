import { createServiceRoleClient } from '@/lib/supabase/server'
import { isMissingTable } from '@/lib/db-missing'
import { depreciationForYear, depreciationPlan, type AssetInput, type DepreciationMethod } from './depreciation'

export interface FixedAsset extends AssetInput {
  company_id: string
  /** st – środek trwały, wnip – wartość niematerialna i prawna, wyp – wyposażenie (bez amortyzacji) */
  kind: 'st' | 'wnip' | 'wyp'
  inventory_number: string | null
  kst: string | null
  acquisition_date: string | null
  document_number: string | null
  ksef_invoice_id: string | null
  ksef_line_no?: string | null
  liquidation_reason: string | null
  location: string | null
  person_responsible: string | null
  notes: string | null
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Środki trwałe firmy z ulepszeniami; ready=false, gdy brak tabel (skrypt 042 nieuruchomiony). */
export async function loadAssets(companyId: string): Promise<{ assets: FixedAsset[]; ready: boolean }> {
  const supabase = createServiceRoleClient()
  const [{ data, error }, { data: changes, error: e2 }] = await Promise.all([
    supabase.from('fixed_assets').select('*').eq('company_id', companyId).order('commissioning_date'),
    supabase.from('fixed_asset_changes').select('asset_id, change_date, amount').eq('company_id', companyId),
  ])
  if (isMissingTable(error) || isMissingTable(e2)) return { assets: [], ready: false }
  if (error) throw new Error(error.message)
  const byAsset = new Map<string, { change_date: string; amount: number }[]>()
  for (const c of changes ?? []) {
    if (!byAsset.has(c.asset_id)) byAsset.set(c.asset_id, [])
    byAsset.get(c.asset_id)!.push({ change_date: c.change_date, amount: num(c.amount) })
  }
  const assets = (data ?? []).map(a => ({
    ...a,
    initial_value: num(a.initial_value),
    rate: num(a.rate),
    degressive_factor: a.degressive_factor != null ? num(a.degressive_factor) : null,
    opening_depreciation: num(a.opening_depreciation),
    cost_limit: a.cost_limit != null ? num(a.cost_limit) : null,
    method: a.method as DepreciationMethod,
    improvements: byAsset.get(a.id) ?? [],
  })) as FixedAsset[]
  return { assets, ready: true }
}

export interface AssetYearRow {
  asset: FixedAsset
  valueEnd: number
  accumulatedStart: number
  yearAmount: number
  yearTaxCost: number
  accumulatedEnd: number
  netEnd: number
  months: Record<number, number>
}

/** Środek trwały albo WNiP (wyposażenie się nie amortyzuje). */
export const isDepreciable = (a: Pick<FixedAsset, 'kind'>) => a.kind !== 'wyp'

/** Zestawienie odpisów za rok dla każdego składnika. */
export function assetsYear(assets: FixedAsset[], year: number): AssetYearRow[] {
  return assets.map(a => {
    const plan = depreciationPlan(a, `${year}-12`)
    const before = plan.filter(e => e.month < `${year}-01`)
    const inYear = plan.filter(e => e.month.startsWith(`${year}-`))
    const accumulatedStart = (a.opening_depreciation ?? 0) + before.reduce((s, e) => s + e.amount, 0)
    const yearAmount = inYear.reduce((s, e) => s + e.amount, 0)
    const valueEnd = a.initial_value + (a.improvements ?? []).filter(i => i.change_date <= `${year}-12-31`).reduce((s, i) => s + i.amount, 0)
    const months: Record<number, number> = {}
    for (const e of inYear) months[Number(e.month.slice(5, 7))] = e.amount
    return {
      asset: a,
      valueEnd: Math.round(valueEnd * 100) / 100,
      accumulatedStart: Math.round(accumulatedStart * 100) / 100,
      yearAmount: Math.round(yearAmount * 100) / 100,
      yearTaxCost: Math.round(inYear.reduce((s, e) => s + e.taxCost, 0) * 100) / 100,
      accumulatedEnd: Math.round((accumulatedStart + yearAmount) * 100) / 100,
      netEnd: Math.round((valueEnd - accumulatedStart - yearAmount) * 100) / 100,
      months,
    }
  })
}

/** Odpisy amortyzacyjne miesiąca (suma) do KPiR / dekretacji: { month: { amount, taxCost } }. */
export function monthlyDepreciation(assets: FixedAsset[], year: number) {
  const out: Record<number, { amount: number; taxCost: number; items: { id: string; name: string; amount: number; taxCost: number }[] }> = {}
  // wyposażenie nie jest amortyzowane (koszt idzie z faktury)
  for (const a of assets.filter(isDepreciable)) {
    for (const e of depreciationForYear(a, year)) {
      const m = Number(e.month.slice(5, 7))
      out[m] ??= { amount: 0, taxCost: 0, items: [] }
      out[m].amount = Math.round((out[m].amount + e.amount) * 100) / 100
      out[m].taxCost = Math.round((out[m].taxCost + e.taxCost) * 100) / 100
      out[m].items.push({ id: a.id, name: a.name, amount: e.amount, taxCost: e.taxCost })
    }
  }
  return out
}
