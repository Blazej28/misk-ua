/**
 * Panel inwestora – część bez bazy: miesiące przychodów i kosztów, trend, zwrot z wkładów, ROI przedsięwzięć
 * i podsumowanie grantów. Plik identyczny w PL, SK i UA (teksty kraju w lib/investor/texts.ts).
 */

import { round2 } from '@/lib/utils'

export const STAKE_FLOW_KINDS = ['contribution', 'loan', 'payout', 'loan_repayment'] as const
export type FlowKind = (typeof STAKE_FLOW_KINDS)[number]
/** Pieniądze wchodzące do firmy od udziałowca (wkład, pożyczka). */
export const FLOW_IN: readonly FlowKind[] = ['contribution', 'loan']

export const GRANT_STATUSES = ['opportunity', 'applied', 'granted', 'settling', 'settled', 'rejected'] as const
export type GrantStatus = (typeof GRANT_STATUSES)[number]

export interface MonthPoint {
  month: string
  revenue: number
  costs: number
  result: number
}

export interface DatedAmount {
  date: string | null
  amount: number
}

/** Ostatnie `count` miesięcy (RRRR-MM) kończące się miesiącem dnia `today`, od najstarszego. */
export function lastMonths(today: string, count: number): string[] {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7)) - 1
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - (count - 1 - i), 1))
    return d.toISOString().slice(0, 7)
  })
}

/** Zsumowanie przychodów i kosztów w miesiące (tylko miesiące z listy). */
export function monthSeries(months: string[], revenue: DatedAmount[], costs: DatedAmount[]): MonthPoint[] {
  const idx = new Map(months.map((m, i) => [m, i]))
  const pts = months.map(month => ({ month, revenue: 0, costs: 0, result: 0 }))
  for (const r of revenue) {
    const i = r.date ? idx.get(r.date.slice(0, 7)) : undefined
    if (i !== undefined) pts[i].revenue += Number(r.amount) || 0
  }
  for (const c of costs) {
    const i = c.date ? idx.get(c.date.slice(0, 7)) : undefined
    if (i !== undefined) pts[i].costs += Number(c.amount) || 0
  }
  return pts.map(p => ({
    month: p.month,
    revenue: round2(p.revenue),
    costs: round2(p.costs),
    result: round2(p.revenue - p.costs),
  }))
}

export interface PeriodTotals {
  revenue: number
  costs: number
  result: number
  /** wynik ÷ przychody, % (null bez przychodów) */
  margin: number | null
}

export function totals(points: MonthPoint[]): PeriodTotals {
  const revenue = round2(points.reduce((s, p) => s + p.revenue, 0))
  const costs = round2(points.reduce((s, p) => s + p.costs, 0))
  const result = round2(revenue - costs)
  return { revenue, costs, result, margin: revenue > 0 ? round2((result / revenue) * 100) : null }
}

/** Zmiana w %: null, gdy poprzednio 0 (nie da się porównać). */
export function change(now: number, before: number): number | null {
  if (!before) return null
  return round2(((now - before) / Math.abs(before)) * 100)
}

/** Seria 24 miesięcy → ostatnie 12, poprzednie 12 i trend przychodów oraz wyniku. */
export function yearOverYear(points24: MonthPoint[]) {
  const last = points24.slice(-12)
  const prev = points24.slice(-24, -12)
  const now = totals(last)
  const before = totals(prev)
  return {
    last,
    now,
    before,
    revenueChange: change(now.revenue, before.revenue),
    resultChange: change(now.result, before.result),
  }
}

export interface FlowRow {
  stake_id: string
  kind: FlowKind
  amount: number
}

export interface MoneySummary {
  contributed: number
  loaned: number
  paidOut: number
  repaid: number
  /** włożone − wyjęte: ile jeszcze „pracuje” w firmie */
  inBusiness: number
  /** wypłaty ÷ wkłady (gotówkowy zwrot), % */
  cashReturnPct: number | null
}

export function moneySummary(flows: FlowRow[]): MoneySummary {
  let contributed = 0
  let loaned = 0
  let paidOut = 0
  let repaid = 0
  for (const f of flows) {
    const a = Number(f.amount) || 0
    if (f.kind === 'contribution') contributed += a
    else if (f.kind === 'loan') loaned += a
    else if (f.kind === 'payout') paidOut += a
    else if (f.kind === 'loan_repayment') repaid += a
  }
  const putIn = contributed + loaned
  return {
    contributed: round2(contributed),
    loaned: round2(loaned),
    paidOut: round2(paidOut),
    repaid: round2(repaid),
    inBusiness: round2(putIn - paidOut - repaid),
    cashReturnPct: contributed > 0 ? round2((paidOut / contributed) * 100) : null,
  }
}

/** Udział w wyniku: wynik × procent udziałów. */
export function shareOf(result: number, sharePct: number | null | undefined): number | null {
  if (sharePct == null || !Number.isFinite(Number(sharePct))) return null
  return round2((result * Number(sharePct)) / 100)
}

export interface ProjectFigures {
  revenue: number
  costs: number
  planned: number | null
  revenuePlan: number | null
}

/** ROI przedsięwzięcia: (przychody − koszty) ÷ koszty; wykorzystanie budżetu: koszty ÷ plan. */
export function projectKpi(p: ProjectFigures) {
  const profit = round2(p.revenue - p.costs)
  return {
    profit,
    roi: p.costs > 0 ? round2((profit / p.costs) * 100) : null,
    margin: p.revenue > 0 ? round2((profit / p.revenue) * 100) : null,
    budgetUsed: p.planned && p.planned > 0 ? round2((p.costs / p.planned) * 100) : null,
  }
}

export interface GrantRow {
  status: GrantStatus
  amount_requested: number | null
  amount_granted: number | null
  amount_received: number | null
  amount_spent: number | null
  apply_deadline: string | null
  settle_deadline: string | null
}

export function grantSummary(grants: GrantRow[], today: string) {
  const n = (v: number | null) => Number(v) || 0
  const open = grants.filter(g => g.status === 'opportunity' || g.status === 'applied')
  const won = grants.filter(g => g.status === 'granted' || g.status === 'settling' || g.status === 'settled')
  const toSettle = grants.filter(g => g.status === 'granted' || g.status === 'settling')
  const deadlines = grants
    .map(g =>
      g.status === 'opportunity'
        ? g.apply_deadline
        : g.status === 'granted' || g.status === 'settling'
          ? g.settle_deadline
          : null,
    )
    .filter((d): d is string => !!d && d >= today)
    .sort()
  return {
    pipeline: round2(open.reduce((s, g) => s + n(g.amount_requested), 0)),
    granted: round2(won.reduce((s, g) => s + n(g.amount_granted), 0)),
    received: round2(won.reduce((s, g) => s + n(g.amount_received), 0)),
    /** przyznane, a jeszcze niewydane / nierozliczone */
    toSpend: round2(toSettle.reduce((s, g) => s + Math.max(0, n(g.amount_granted) - n(g.amount_spent)), 0)),
    openCount: open.length,
    activeCount: toSettle.length,
    nextDeadline: deadlines[0] ?? null,
  }
}

/** Procent wydania grantu (0–100, null bez kwoty przyznanej). */
export function grantProgress(g: Pick<GrantRow, 'amount_granted' | 'amount_spent'>): number | null {
  const granted = Number(g.amount_granted) || 0
  if (granted <= 0) return null
  return Math.min(100, round2(((Number(g.amount_spent) || 0) / granted) * 100))
}

export const isGrantStatus = (v: unknown): v is GrantStatus =>
  typeof v === 'string' && (GRANT_STATUSES as readonly string[]).includes(v)
export const isFlowKind = (v: unknown): v is FlowKind =>
  typeof v === 'string' && (STAKE_FLOW_KINDS as readonly string[]).includes(v)

/** Kwota z formularza: liczba ≥ 0 albo null (przecinek jak kropka, spacje ignorowane). */
export function amountOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/\s| /g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? round2(n) : null
}

export const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
export const dateOrNull = (v: unknown): string | null => (typeof v === 'string' && ISO_DATE.test(v) ? v : null)
export const textOrNull = (v: unknown, max = 500): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s ? s.slice(0, max) : null
}

/** E-mail do porównania przez ilike bez znaków wieloznacznych (_ i % w adresach). */
export const likeExact = (email: string) => email.trim().replace(/[\\%_*]/g, m => `\\${m}`)

/** Na ile miesięcy kosztów wystarcza gotówka (średnie koszty z 12 mies.); null bez kosztów albo gotówki. */
export function cashCoverageMonths(cash: number | null | undefined, costs12: number): number | null {
  if (cash == null || !Number.isFinite(Number(cash)) || !(costs12 > 0)) return null
  return Math.round((Number(cash) / (costs12 / 12)) * 10) / 10
}

/** Suma udziałów wpisanych udziałowców (bez pustych); wolne udziały = 100 − suma (nie mniej niż 0). */
export function shareTotals(shares: (number | null | undefined)[]) {
  const total = round2(shares.reduce<number>((s, v) => s + (Number(v) || 0), 0))
  return { total, free: round2(Math.max(0, 100 - total)), over: total > 100.0001 }
}

export type SignalCode =
  'cash_negative' | 'loss' | 'revenue_drop' | 'overdue_high' | 'low_coverage' | 'grant_deadline' | 'tax_overdue'
export interface Signal {
  code: SignalCode
  level: 'danger' | 'warn' | 'info'
  /** kwota, procent albo liczba miesięcy – zależnie od sygnału */
  value?: number
  date?: string | null
}

export interface SignalInput {
  today: string
  now: PeriodTotals
  revenueChange: number | null
  cash: {
    start: number
    overdue: number
    horizons: { days: number; cautious: number; low: { amount: number; date: string | null } }[]
  } | null
  nextGrantDeadline: string | null
  /** podatki i składki od księgowej: kwota pozostała do zapłaty i termin */
  taxes?: { left: number; due_date: string | null }[]
}

const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b.slice(0, 10)}T00:00:00Z`) - Date.parse(`${a.slice(0, 10)}T00:00:00Z`)) / 86400000)

/**
 * „Na co uważać”: najważniejsze sygnały ostrzegawcze spółki dla inwestora, od najpoważniejszych.
 * Progi: spadek przychodów o 20% r/r, zaległe należności > 25% przychodów kwartału, gotówka < 1 mies. kosztów,
 * termin grantu w 30 dni.
 */
export function companySignals(s: SignalInput): Signal[] {
  const out: Signal[] = []
  const h = s.cash?.horizons[s.cash.horizons.length - 1]
  if (h && h.low.amount < 0) out.push({ code: 'cash_negative', level: 'danger', value: h.low.amount, date: h.low.date })
  const overdueTax = (s.taxes ?? []).filter(t => t.left > 0.005 && !!t.due_date && t.due_date < s.today)
  if (overdueTax.length)
    out.push({ code: 'tax_overdue', level: 'danger', value: round2(overdueTax.reduce((x, t) => x + t.left, 0)) })
  if (s.now.result < 0) out.push({ code: 'loss', level: 'warn', value: s.now.result })
  if (s.revenueChange != null && s.revenueChange <= -20)
    out.push({ code: 'revenue_drop', level: 'warn', value: s.revenueChange })
  const quarter = s.now.revenue / 4
  if (s.cash && s.cash.overdue > 0 && quarter > 0 && s.cash.overdue > quarter * 0.25)
    out.push({ code: 'overdue_high', level: 'warn', value: s.cash.overdue })
  const cover = cashCoverageMonths(s.cash?.start, s.now.costs)
  if (cover != null && cover < 1 && !(h && h.low.amount < 0))
    out.push({ code: 'low_coverage', level: 'warn', value: cover })
  if (s.nextGrantDeadline && daysBetween(s.today, s.nextGrantDeadline) <= 30)
    out.push({ code: 'grant_deadline', level: 'info', date: s.nextGrantDeadline })
  return out
}
