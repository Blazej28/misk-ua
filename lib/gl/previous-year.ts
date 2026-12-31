/**
 * Dane za rok poprzedni wpisane ręcznie (firma prowadziła wtedy księgi gdzie indziej) w układzie
 * bilansu i RZiS programu. Funkcje czyste, używane na ekranie i na serwerze.
 */

import type { Statements } from './ledger'
import { BS_POSITIONS, PL_POSITIONS } from './chart'
import { round2 } from '@/lib/utils'

const REVENUE = ['A.I', 'A.II', 'A.III', 'A.IV', 'D', 'G']
const COSTS = ['B.I', 'B.II', 'B.III', 'B.IV', 'B.V', 'B.VI', 'B.VII', 'B.VIII', 'E', 'H']

/** Sumy i wynik z pozycji RZiS. */
export function plTotals(val: (key: string) => number) {
  const revenue = round2(REVENUE.reduce((s, k) => s + val(k), 0))
  const costs = round2(COSTS.reduce((s, k) => s + val(k), 0))
  const grossResult = round2(revenue - costs)
  const incomeTax = val('L')
  return { revenue, costs, grossResult, incomeTax, netResult: round2(grossResult - incomeTax) }
}

/** ledger – z ksiąg w programie, manual – wpisane, none – firma nie działała w poprzednim roku */
export type PreviousSource = 'ledger' | 'manual' | 'none'
export interface PreviousYear {
  source: PreviousSource
  bs: Record<string, number>
  pl: Record<string, number>
}

/** Wynik netto (A.VII pasywów) liczy się z RZiS, więc nie wpisuje się go drugi raz. */
export const BS_COMPUTED = 'PA.VII'

export function previousStatements(p: Pick<PreviousYear, 'bs' | 'pl'>): Statements {
  const pl = PL_POSITIONS.map(x => ({
    key: x.key,
    label: x.label,
    ...(x.extra ? { extra: true } : {}),
    value: round2(p.pl[x.key] ?? 0),
  }))
  const totals = plTotals(k => pl.find(x => x.key === k)?.value ?? 0)
  const balance = BS_POSITIONS.map(x => ({
    ...x,
    value: x.key === BS_COMPUTED ? totals.netResult : round2(p.bs[x.key] ?? 0),
  }))
  const side = (s: 'A' | 'P') => round2(balance.filter(b => b.side === s).reduce((t, b) => t + b.value, 0))
  return { pl, ...totals, balance, assets: side('A'), liabilities: side('P'), unmapped: [] }
}

/**
 * Bilans roku poprzedniego z bilansu otwarcia. W BO wynik roku jest już na koncie 820 razem z latami ubiegłymi,
 * dlatego A.VI = całość minus wynik netto z wpisanego RZiS.
 */
export function bsFromOpening(opening: Record<string, number>, netResult: number): Record<string, number> {
  const out = { ...opening }
  out['PA.VI'] = round2((opening['PA.VI'] ?? 0) + (opening[BS_COMPUTED] ?? 0) - netResult)
  delete out[BS_COMPUTED]
  return out
}

/** Kwota z pola tekstowego: „1 234,56”, „-12.5”; null = błąd, puste = 0. */
export function parseAmount(v: string): number | null {
  const s = v
    .replace(/[\s\u00a0\u202f]/g, '')
    .replace(',', '.')
    .replace('−', '-')
  if (!s) return 0
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null
  const n = Number(s)
  return Math.abs(n) < 1e13 ? n : null
}

export function cleanPrevious(v: unknown): PreviousYear {
  const o = (v ?? {}) as Partial<PreviousYear>
  const nums = (src: unknown, keys: string[]) => {
    const out: Record<string, number> = {}
    for (const k of keys) {
      const n = Number((src as Record<string, unknown> | undefined)?.[k])
      if (Number.isFinite(n) && n !== 0 && Math.abs(n) < 1e13) out[k] = round2(n)
    }
    return out
  }
  return {
    source: o.source === 'manual' || o.source === 'none' ? o.source : 'ledger',
    bs: nums(
      o.bs,
      BS_POSITIONS.map(b => b.key).filter(k => k !== BS_COMPUTED),
    ),
    pl: nums(
      o.pl,
      PL_POSITIONS.map(p => p.key),
    ),
  }
}

/** Kolumna porównawcza: wpisana ręcznie, z ksiąg albo brak. */
export function pickPrevious(saved: PreviousYear | null, ledger: Statements | null): Statements | null {
  if (saved?.source === 'manual') return previousStatements(saved)
  if (saved?.source === 'none') return null
  return ledger
}
