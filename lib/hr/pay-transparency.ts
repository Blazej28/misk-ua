/**
 * Jawność wynagrodzeń (dyrektywa UE 2023/970, polska ustawa w przygotowaniu – stosowanie od 2027 r.):
 * wartościowanie stanowisk wg 4 kryteriów (umiejętności, wysiłek, odpowiedzialność, warunki pracy),
 * widełki dla kandydatów i luka płacowa kobiet i mężczyzn. Luka ≥ 5% w grupie pracy o tej samej wartości,
 * bez obiektywnego uzasadnienia, wymaga wspólnej oceny wynagrodzeń.
 */

import { round2 } from '@/lib/utils'

export const VALUATION_CRITERIA = [
  { key: 'skills', label: 'Umiejętności', hint: 'wykształcenie, kwalifikacje, doświadczenie' },
  { key: 'effort', label: 'Wysiłek', hint: 'fizyczny i umysłowy' },
  { key: 'responsibility', label: 'Odpowiedzialność', hint: 'za ludzi, mienie, wynik' },
  { key: 'conditions', label: 'Warunki pracy', hint: 'otoczenie, czas pracy, zagrożenia' },
] as const

export type CriterionKey = (typeof VALUATION_CRITERIA)[number]['key']
export type Valuation = Record<CriterionKey, number> & {
  position: string
  pay_from?: number | null
  pay_to?: number | null
}

export const GAP_THRESHOLD = 5

export const score = (v: Partial<Record<CriterionKey, number>>) =>
  VALUATION_CRITERIA.reduce((s, c) => s + clamp(v[c.key]), 0)
export const clamp = (n: unknown) => Math.min(5, Math.max(1, Math.round(Number(n) || 1)))

/** Kategoria wartości pracy: suma punktów w przedziałach co 3 (4–6, 7–9, …), stanowiska w jednej kategorii to praca o tej samej wartości. */
export const valueGroup = (points: number) => Math.floor((points - 4) / 3) + 1

export interface PayRowInput {
  position: string | null
  female: boolean | null
  /** pensja zasadnicza brutto przeliczona na pełny etat */
  pay: number
}

const avg = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)
const median = (a: number[]) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Luka płacowa w %: (średnia mężczyzn − średnia kobiet) / średnia mężczyzn. null, gdy brak jednej z grup. */
export function gap(rows: PayRowInput[]) {
  const w = rows.filter(r => r.female === true).map(r => r.pay)
  const m = rows.filter(r => r.female === false).map(r => r.pay)
  const base = { women: w.length, men: m.length, avgWomen: round2(avg(w)), avgMen: round2(avg(m)) }
  if (!w.length || !m.length) return { ...base, mean: null as number | null, median: null as number | null }
  return {
    ...base,
    mean: round2(((avg(m) - avg(w)) / avg(m)) * 100),
    median: round2(((median(m) - median(w)) / median(m)) * 100),
  }
}

export function payGapReport(rows: PayRowInput[], valuations: Valuation[]) {
  const valued = new Map(valuations.map(v => [v.position.trim().toLowerCase(), v]))
  const valid = rows.filter(r => r.pay > 0)
  const positions = [...new Set(valid.map(r => r.position?.trim() || 'bez stanowiska'))].sort((a, b) =>
    a.localeCompare(b, 'pl'),
  )
  const byPosition = positions.map(p => {
    const list = valid.filter(r => (r.position?.trim() || 'bez stanowiska') === p)
    const v = valued.get(p.toLowerCase())
    const pays = list.map(r => r.pay)
    const outside =
      v && (v.pay_from || v.pay_to)
        ? pays.filter(x => (v.pay_from && x < Number(v.pay_from)) || (v.pay_to && x > Number(v.pay_to))).length
        : 0
    return { position: p, points: v ? score(v) : null, ...gap(list), outsideRange: outside }
  })
  const groups = new Map<number, PayRowInput[]>()
  for (const r of valid) {
    const v = valued.get((r.position ?? '').trim().toLowerCase())
    if (!v) continue
    const g = valueGroup(score(v))
    groups.set(g, [...(groups.get(g) ?? []), r])
  }
  const byValue = [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([g, list]) => {
      const res = gap(list)
      return {
        group: g,
        positions: [...new Set(list.map(r => r.position ?? ''))],
        ...res,
        alert: res.mean !== null && Math.abs(res.mean) >= GAP_THRESHOLD,
      }
    })
  return {
    overall: gap(valid),
    byPosition,
    byValue,
    unknownGender: valid.filter(r => r.female === null).length,
    notValued: byPosition.filter(p => p.points === null && p.position !== 'bez stanowiska').map(p => p.position),
  }
}

/** Pensja na pełny etat: zasadnicza × 40 / godziny tygodniowo (brak godzin = pełny etat). */
export const fullTimePay = (salary: number, hoursPerWeek: number | null | undefined) =>
  hoursPerWeek && hoursPerWeek > 0 && hoursPerWeek < 40 ? round2((salary * 40) / hoursPerWeek) : round2(salary)
