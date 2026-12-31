import { round2 } from '@/lib/utils'
import { homeAmount, providerDef, shiftMonth, type ServiceCost } from './core'

/** Przegląd kosztów usług wszystkich projektów firmy po miesiącach (czyste funkcje; odczyt: monthly.ts). */

/** Koszt jednej usługi w miesiącu, w walucie firmy; amount null = kwota czeka na kurs. */
export interface MonthlyCost {
  project_id: string
  project: string
  /** Portal albo własna nazwa przy „Inny portal” */
  portal: string
  /** RRRR-MM */
  month: string
  amount: number | null
}

export function toMonthlyCost(
  c: Pick<ServiceCost, 'amount' | 'currency' | 'fx_rate' | 'month'>,
  service: { project_id: string; provider: string; name: string },
  project: string,
): MonthlyCost {
  return {
    project_id: service.project_id,
    project,
    portal: service.provider === 'other' ? service.name : providerDef(service.provider).label,
    month: c.month,
    amount: homeAmount(c),
  }
}

/** `count` miesięcy kończących się na `last`, od najstarszego. */
export const lastMonths = (last: string, count: number) =>
  Array.from({ length: count }, (_, i) => shiftMonth(last, i - count + 1))

export interface MatrixRow {
  key: string
  label: string
  project_id: string | null
  /** Po jednej kwocie na miesiąc; null = brak kosztu w tym miesiącu */
  values: (number | null)[]
  total: number
}
export interface CostMatrix {
  rows: MatrixRow[]
  totals: number[]
  total: number
  /** Ile kosztów bez kursu nie weszło do sum */
  missing: number
}

/** Tabela projekt × miesiąc albo portal × miesiąc, od najdroższego wiersza. */
export function costMatrix(costs: MonthlyCost[], months: string[], by: 'project' | 'portal'): CostMatrix {
  const at = new Map(months.map((m, i) => [m, i]))
  const rows = new Map<string, MatrixRow>()
  const totals = months.map(() => 0)
  let missing = 0
  for (const c of costs) {
    const i = at.get(c.month)
    if (i === undefined) continue
    if (c.amount === null) {
      missing++
      continue
    }
    const key = by === 'project' ? c.project_id : c.portal
    let row = rows.get(key)
    if (!row) {
      row = {
        key,
        label: by === 'project' ? c.project : c.portal,
        project_id: by === 'project' ? c.project_id : null,
        values: months.map(() => null),
        total: 0,
      }
      rows.set(key, row)
    }
    row.values[i] = round2((row.values[i] ?? 0) + c.amount)
    row.total = round2(row.total + c.amount)
    totals[i] = round2(totals[i] + c.amount)
  }
  return {
    rows: [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, 'pl')),
    totals,
    total: round2(totals.reduce((a, b) => a + b, 0)),
    missing,
  }
}

/** Zmiana względem poprzedniego miesiąca w procentach; null, gdy nie ma do czego porównać. */
export const changePercent = (now: number, before: number | undefined) =>
  before ? Math.round(((now - before) / before) * 100) : null
