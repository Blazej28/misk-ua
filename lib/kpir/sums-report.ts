import { socialZus, zusParams, type ZusVariant } from '@/lib/settlement/zus'
import { round2 } from '@/lib/utils'
import type { KpirMonthSum, PitSettingsRow } from './book'

/**
 * „Zestawienie sum KPiR” za miesiąc – układ znany z programów księgowych (np. MK):
 * sumy kolumn miesiąca z ramką Przychód / Wydatki / Dochód, sumy kolumn miesiąc po miesiącu (bieżąco i narastająco),
 * dochód bieżąco i narastająco oraz dochód roczny ze spisem z natury. Opcjonalnie składki ZUS właściciela.
 * Funkcja czysta – dane z /api/ksiegi (księga za rok i zaliczki PIT).
 */

export const MONTH_NAMES = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
]
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

/** Kolumny KPiR (wzór od 2026 r.) w kolejności wydruku. */
export const KPIR_COLUMNS = [
  { key: 'k7', no: 7, label: 'Wartość sprzedanych towarów i usług' },
  { key: 'k8', no: 8, label: 'Pozostałe przychody' },
  { key: 'k9', no: 9, label: 'Razem przychód (7 + 8)' },
  { key: 'k10', no: 10, label: 'Zakup towarów handlowych i materiałów wg cen zakupu' },
  { key: 'k11', no: 11, label: 'Koszty uboczne zakupu' },
  { key: 'k12', no: 12, label: 'Wynagrodzenia w gotówce i w naturze' },
  { key: 'k13', no: 13, label: 'Pozostałe wydatki' },
  { key: 'k14', no: 14, label: 'Razem wydatki (12 + 13)' },
  { key: 'k15', no: 15, label: 'Pole wolne' },
  { key: 'k16', no: 16, label: 'Koszty działalności badawczo-rozwojowej' },
] as const

export type KpirColKey = (typeof KPIR_COLUMNS)[number]['key']
export type ColSums = Record<KpirColKey, number>

export interface IncomeRow {
  month: number
  revenue: number
  costs: number
  income: number
}

export interface ZusRow {
  month: number
  base: number
  emerytalna: number
  rentowa: number
  chorobowa: number
  wypadkowa: number
  fp: number
  social: number
  health: number
  total: number
}

export interface KpirSumsReport {
  year: number
  month: number
  /** sumy kolumn wybranego miesiąca */
  monthSums: ColSums
  box: { revenue: number; costs: number; income: number }
  current: (ColSums & { month: number })[]
  cumulative: (ColSums & { month: number })[]
  incomeCurrent: IncomeRow[]
  incomeCumulative: IncomeRow[]
  annual: {
    revenue: number
    inventoryStart: number
    k10: number
    k11: number
    inventoryEnd: number
    /** remanent końcowy nie jest jeszcze wpisany – przyjęto wartość z początku roku */
    inventoryEndAssumed: boolean
    k14: number
    costs: number
    income: number
  }
  zus: { rows: ZusRow[]; total: Omit<ZusRow, 'month'> } | null
}

const EMPTY = (): ColSums => ({ k7: 0, k8: 0, k9: 0, k10: 0, k11: 0, k12: 0, k13: 0, k14: 0, k15: 0, k16: 0 })
const KEYS = KPIR_COLUMNS.map(c => c.key)

function colsOf(m: KpirMonthSum | undefined): ColSums {
  const out = EMPTY()
  if (!m) return out
  for (const k of KEYS) out[k] = round2(Number(m[k]) || 0)
  return out
}

/** Wydatki miesiąca jak w programach księgowych: kol. 10 + 11 + 14 (bez remanentów). */
const costsOf = (c: ColSums) => round2(c.k10 + c.k11 + c.k14)

export function buildKpirSumsReport(input: {
  year: number
  month: number
  months: KpirMonthSum[]
  settings: Pick<
    PitSettingsRow,
    'inventory_start' | 'inventory_end' | 'zus_variant' | 'zus_sickness' | 'zus_base_override' | 'zus_accident_rate'
  >
  /** składki z zaliczek PIT (społeczne i zdrowotna wg miesięcy); bez – zestawienie bez ZUS */
  pitMonths?: { month: number; social: number; health: number }[] | null
}): KpirSumsReport {
  const month = Math.min(12, Math.max(1, Math.round(input.month)))
  const byMonth = new Map(input.months.map(m => [m.month, m]))
  const current: KpirSumsReport['current'] = []
  const cumulative: KpirSumsReport['cumulative'] = []
  const incomeCurrent: IncomeRow[] = []
  const incomeCumulative: IncomeRow[] = []
  const acc = EMPTY()
  for (let m = 1; m <= month; m++) {
    const c = colsOf(byMonth.get(m))
    for (const k of KEYS) acc[k] = round2(acc[k] + c[k])
    current.push({ month: m, ...c })
    cumulative.push({ month: m, ...acc })
    incomeCurrent.push({ month: m, revenue: c.k9, costs: costsOf(c), income: round2(c.k9 - costsOf(c)) })
    incomeCumulative.push({ month: m, revenue: acc.k9, costs: costsOf(acc), income: round2(acc.k9 - costsOf(acc)) })
  }
  const monthSums = current[month - 1]
  const { month: _m, ...ms } = monthSums
  void _m

  const invStart = round2(Number(input.settings.inventory_start) || 0)
  const endEntered = input.settings.inventory_end !== null && input.settings.inventory_end !== undefined
  const invEnd = endEntered ? round2(Number(input.settings.inventory_end) || 0) : invStart
  const annualCosts = round2(invStart + acc.k10 + acc.k11 - invEnd + acc.k14)

  let zus: KpirSumsReport['zus'] = null
  if (input.pitMonths?.length) {
    const s = input.settings
    const z = socialZus(
      {
        variant: (s.zus_variant as ZusVariant) || 'duzy',
        sickness: !!s.zus_sickness,
        baseOverride: s.zus_base_override,
        accidentRate: s.zus_accident_rate,
      },
      zusParams(input.year),
    )
    const pm = new Map(input.pitMonths.map(p => [p.month, p]))
    const rows: ZusRow[] = []
    for (let m = 1; m <= month; m++) {
      const p = pm.get(m)
      const on = !!p && (Number(p.social) || 0) > 0
      const health = round2(Number(p?.health) || 0)
      const social = on ? round2(Number(p!.social)) : 0
      rows.push({
        month: m,
        base: on ? z.base : 0,
        emerytalna: on ? z.emerytalna : 0,
        rentowa: on ? z.rentowa : 0,
        chorobowa: on ? z.chorobowa : 0,
        wypadkowa: on ? z.wypadkowa : 0,
        fp: on ? z.fp : 0,
        social,
        health,
        total: round2(social + health),
      })
    }
    const sum = (k: keyof Omit<ZusRow, 'month' | 'base'>) => round2(rows.reduce((t, r) => t + r[k], 0))
    zus = {
      rows,
      total: {
        base: 0,
        emerytalna: sum('emerytalna'),
        rentowa: sum('rentowa'),
        chorobowa: sum('chorobowa'),
        wypadkowa: sum('wypadkowa'),
        fp: sum('fp'),
        social: sum('social'),
        health: sum('health'),
        total: sum('total'),
      },
    }
  }

  return {
    year: input.year,
    month,
    monthSums: ms,
    box: { revenue: ms.k9, costs: costsOf(ms), income: round2(ms.k9 - costsOf(ms)) },
    current,
    cumulative,
    incomeCurrent,
    incomeCumulative,
    annual: {
      revenue: acc.k9,
      inventoryStart: invStart,
      k10: acc.k10,
      k11: acc.k11,
      inventoryEnd: invEnd,
      inventoryEndAssumed: !endEntered,
      k14: acc.k14,
      costs: annualCosts,
      income: round2(acc.k9 - annualCosts),
    },
    zus,
  }
}
