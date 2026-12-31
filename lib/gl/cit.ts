/**
 * CIT z ksiąg rachunkowych: zaliczki miesięczne / kwartalne / uproszczone i zeznanie roczne CIT-8 (wyliczenie).
 * Przychody podatkowe = przychody RZiS − przychody niepodatkowe (konta oznaczone NPNP, korekty) + dodatkowe przychody.
 * Koszty podatkowe = koszty RZiS (bez podatku dochodowego) − NKUP (konta i korekty) + dodatkowe KUP.
 * Bez importów serwerowych.
 */

import type { GlAccountRow, LedgerLine } from './ledger'
import { synthetic } from './chart'
import { round2 } from '@/lib/utils'

export interface CitSettings {
  rate: 9 | 19
  method: 'monthly' | 'quarterly' | 'simplified'
  /** podatek z zeznania za rok poprzedni / dwa lata wcześniej — dla zaliczek uproszczonych (1/12) */
  simplified_tax: number | null
  loss_deduction: number
  estonian: boolean
}
export const DEFAULT_CIT: CitSettings = {
  rate: 19,
  method: 'monthly',
  simplified_tax: null,
  loss_deduction: 0,
  estonian: false,
}

export interface CitAdjustment {
  month: number
  kind: 'nkup' | 'npnp' | 'kup' | 'przychod' | 'darowizna'
  amount: number
  description?: string | null
}

export const ADJ_LABELS: Record<CitAdjustment['kind'], string> = {
  nkup: 'Koszty niestanowiące KUP (zwiększa dochód)',
  npnp: 'Przychody niepodatkowe (zmniejsza dochód)',
  kup: 'Dodatkowe koszty podatkowe (np. zapłacone wynagrodzenia z lat ubiegłych)',
  przychod: 'Dodatkowe przychody podatkowe',
  darowizna: 'Darowizny do odliczenia (tylko w zeznaniu)',
}

const REVENUE = new Set(['A.I', 'A.IV', 'D', 'G'])
const COSTS = new Set(['B.I', 'B.II', 'B.III', 'B.IV', 'B.V', 'B.VI', 'B.VII', 'B.VIII', 'E', 'H'])

export interface CitMonth {
  month: number
  revenue: number
  costs: number
  taxRevenue: number
  taxCosts: number
  income: number
  base: number
  taxCum: number
  advance: number
}

export interface CitYear {
  months: CitMonth[]
  annual: {
    revenue: number
    costs: number
    npnp: number
    nkup: number
    extraRevenue: number
    extraCosts: number
    taxRevenue: number
    taxCosts: number
    income: number
    loss: number
    lossDeduction: number
    donations: number
    base: number
    tax: number
    advances: number
    toPay: number
  }
}

/** Obroty miesięczne pozycji RZiS z podziałem na przychody/koszty i oznaczenia NKUP/NPNP. */
export function monthlyPl(
  lines: LedgerLine[],
  accounts: GlAccountRow[],
  flags: Record<string, 'nkup' | 'npnp' | null | undefined>,
) {
  const by = new Map(accounts.map(a => [a.number, a]))
  const find = (n: string) => by.get(n) ?? by.get(synthetic(n))
  const flagOf = (n: string) => flags[n] ?? flags[synthetic(n)] ?? null
  const m = Array.from({ length: 12 }, () => ({ revenue: 0, costs: 0, npnp: 0, nkup: 0 }))
  for (const l of lines) {
    if (l.journal === 'ZAM' || l.journal === 'BO') continue
    const a = find(l.account_number)
    const pos = a?.pl_position
    if (!pos) continue
    const i = Number(l.booking_date.slice(5, 7)) - 1
    const s = l.side === 'Wn' ? l.amount : -l.amount
    if (REVENUE.has(pos)) {
      m[i].revenue -= s
      if (flagOf(l.account_number) === 'npnp') m[i].npnp -= s
    } else if (COSTS.has(pos)) {
      m[i].costs += s
      if (flagOf(l.account_number) === 'nkup') m[i].nkup += s
    }
  }
  return m.map(x => ({
    revenue: round2(x.revenue),
    costs: round2(x.costs),
    npnp: round2(x.npnp),
    nkup: round2(x.nkup),
  }))
}

export function computeCit(
  pl: ReturnType<typeof monthlyPl>,
  adj: CitAdjustment[],
  s: CitSettings,
  lossCarried = 0,
): CitYear {
  const months: CitMonth[] = []
  let cum = { revenue: 0, costs: 0, taxRevenue: 0, taxCosts: 0 }
  let paid = 0
  for (let i = 0; i < 12; i++) {
    const a = adj.filter(x => x.month === i + 1)
    const sum = (k: CitAdjustment['kind']) => a.filter(x => x.kind === k).reduce((t, x) => t + x.amount, 0)
    const taxRevenue = pl[i].revenue - pl[i].npnp - sum('npnp') + sum('przychod')
    const taxCosts = pl[i].costs - pl[i].nkup - sum('nkup') + sum('kup')
    cum = {
      revenue: cum.revenue + pl[i].revenue,
      costs: cum.costs + pl[i].costs,
      taxRevenue: cum.taxRevenue + taxRevenue,
      taxCosts: cum.taxCosts + taxCosts,
    }
    const income = round2(cum.taxRevenue - cum.taxCosts)
    const base = Math.max(0, Math.round(income - Math.min(Math.max(0, income), lossCarried)))
    const taxCum = Math.round((base * s.rate) / 100)
    let advance = 0
    if (!s.estonian) {
      if (s.method === 'simplified') advance = Math.round((s.simplified_tax ?? 0) / 12)
      else if (s.method === 'monthly' || (i + 1) % 3 === 0) advance = Math.max(0, taxCum - paid)
    }
    paid += advance
    months.push({
      month: i + 1,
      revenue: round2(cum.revenue),
      costs: round2(cum.costs),
      taxRevenue: round2(cum.taxRevenue),
      taxCosts: round2(cum.taxCosts),
      income,
      base,
      taxCum,
      advance,
    })
  }
  const tot = (k: 'revenue' | 'costs' | 'npnp' | 'nkup') => round2(pl.reduce((t, x) => t + x[k], 0))
  const adjSum = (k: CitAdjustment['kind']) => round2(adj.filter(x => x.kind === k).reduce((t, x) => t + x.amount, 0))
  const revenue = tot('revenue')
  const costs = tot('costs')
  const npnp = round2(tot('npnp') + adjSum('npnp'))
  const nkup = round2(tot('nkup') + adjSum('nkup'))
  const extraRevenue = adjSum('przychod')
  const extraCosts = adjSum('kup')
  const taxRevenue = round2(revenue - npnp + extraRevenue)
  const taxCosts = round2(costs - nkup + extraCosts)
  const diff = round2(taxRevenue - taxCosts)
  const income = Math.max(0, diff)
  const loss = Math.max(0, -diff)
  const lossDeduction = Math.min(income, Math.max(0, s.loss_deduction || lossCarried))
  // darowizny: do 10% dochodu (ogólny limit z art. 18 ust. 1 pkt 1 ustawy o CIT)
  const donations = Math.min(adjSum('darowizna'), round2((income - lossDeduction) * 0.1))
  const base = Math.max(0, Math.round(income - lossDeduction - donations))
  const tax = s.estonian ? 0 : Math.round((base * s.rate) / 100)
  const advances = months.reduce((t, m) => t + m.advance, 0)
  return {
    months,
    annual: {
      revenue,
      costs,
      npnp,
      nkup,
      extraRevenue,
      extraCosts,
      taxRevenue,
      taxCosts,
      income,
      loss,
      lossDeduction,
      donations,
      base,
      tax,
      advances,
      toPay: tax - advances,
    },
  }
}
