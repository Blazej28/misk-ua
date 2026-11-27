import { materialUnitPrice, type CostingKit, type CostingMaterial } from './materials'

export interface KitCalcLine {
  material_id: string
  name: string
  unit: string
  role: 'aux' | 'base'
  /** Zużycie na j.m. pracy (bez zapasu) */
  per_unit: number
  reserve_pct: number
  /** Potrzebna ilość z zapasem */
  need: number
  package_qty: number
  /** Pełne opakowania do kupienia */
  packages: number
  /** Koszt wg zużycia */
  cost: number
  /** Koszt pełnych opakowań */
  cost_packages: number
  proposal: boolean
  missing: boolean
}

const r4 = (x: number) => Math.round(x * 10000) / 10000

/** Materiały na podaną ilość pracy (np. m² ściany): ilości z zapasem, pełne opakowania i koszty. */
export function kitCalc(kit: Pick<CostingKit, 'items'>, materials: Map<string, CostingMaterial>, amount: number) {
  const a = Number.isFinite(amount) && amount > 0 ? amount : 0
  const lines: KitCalcLine[] = kit.items.map(it => {
    const m = materials.get(it.material_id)
    const per = Number(it.consumption) || 0
    const res = Number(it.reserve_pct) || 0
    const need = r4(per * a * (1 + res / 100))
    const pq = Number(m?.package_qty) || 0
    const packages = pq > 0 && need > 0 ? Math.ceil(need / pq - 1e-9) : 0
    const unitPrice = m ? materialUnitPrice(m) : 0
    return {
      material_id: it.material_id,
      name: m?.name ?? '(usunięty materiał)',
      unit: m?.unit ?? '',
      role: it.role,
      per_unit: per,
      reserve_pct: res,
      need,
      package_qty: pq,
      packages,
      cost: r4(unitPrice * need),
      cost_packages: r4(packages * (Number(m?.price_net) || 0)),
      proposal: !!(it.proposal || m?.proposal),
      missing: !m || !(Number(m.price_net) > 0),
    }
  })
  const sum = (f: (l: KitCalcLine) => number) => r4(lines.reduce((s, l) => s + f(l), 0))
  return { amount: a, lines, cost: sum(l => l.cost), cost_packages: sum(l => l.cost_packages) }
}
