import { round2 } from '@/lib/utils'

const r4 = (x: number) => Math.round(x * 10000) / 10000

export interface Stocktake {
  id: string
  stocktake_date: string
  title: string | null
  status: 'open' | 'closed'
  note: string | null
  created_at: string
  closed_at: string | null
  lines?: number
  counted?: number
}
export interface StocktakeLine {
  id: string
  item_id: string
  name: string
  unit: string
  category: string | null
  /** Stan w programie na dzień remanentu */
  expected: number
  /** Ilość policzona (null = jeszcze nie spisano) */
  counted: number | null
  unit_price: number | null
}

/** Różnica i wartości remanentu (do podsumowania i wydruku). */
export function stocktakeTotals(lines: Pick<StocktakeLine, 'expected' | 'counted' | 'unit_price'>[]) {
  let expectedValue = 0
  let countedValue = 0
  let diffValue = 0
  let counted = 0
  let differences = 0
  for (const l of lines) {
    const p = l.unit_price ?? 0
    expectedValue += l.expected * p
    if (l.counted == null) continue
    counted++
    countedValue += l.counted * p
    const d = r4(l.counted - l.expected)
    if (d !== 0) {
      differences++
      diffValue += d * p
    }
  }
  return {
    lines: lines.length,
    counted,
    differences,
    expectedValue: round2(expectedValue),
    countedValue: round2(countedValue),
    diffValue: round2(diffValue),
  }
}
