/**
 * Warunki umowy z kontrahentem i rozpisanie niedopłaty faktury (czyste funkcje, bez bazy).
 *
 * Umowa podaje:
 *  - kaucję krótkoterminową (zabezpieczenie należytego wykonania), zwracaną X dni po odbiorze końcowym,
 *  - kaucję długoterminową (zabezpieczenie rękojmi / gwarancji), zwracaną po Y miesiącach od odbioru,
 *  - potrącenia za koszty budowy (media, zaplecze, ubezpieczenie budowy, sprzątanie…) w % albo kwotą od faktury.
 * Gdy płatność za fakturę przychodzi niższa, różnica dzieli się na te pozycje.
 */

import { round2 } from '@/lib/utils'

export type DeductionKind = 'retention_short' | 'retention_long' | 'cost' | 'other'
export type Base = 'gross' | 'net'

export interface CostTerm {
  label: string
  mode: 'percent' | 'amount'
  value: number
  base: Base
}

export interface ContractTerms {
  retention_base: Base
  retention_short_percent: number | null
  retention_short_days: number | null
  retention_long_percent: number | null
  retention_long_months: number | null
  deductions: CostTerm[]
}

export interface DeductionLine {
  kind: DeductionKind
  label: string
  amount: number
  due_date: string | null
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
export const pctOrNull = (v: unknown) => {
  const n = num(v)
  return n !== null && n > 0 && n <= 100 ? round2(n) : null
}
export const intOrNull = (v: unknown, max = 1200) => {
  const n = num(v)
  return n !== null && n >= 0 ? Math.min(Math.floor(n), max) : null
}

/** Lista potrąceń kosztowych z dowolnego wejścia (formularz, odpowiedź AI). */
export function normalizeCosts(v: unknown): CostTerm[] {
  if (!Array.isArray(v)) return []
  const out: CostTerm[] = []
  for (const raw of v.slice(0, 20)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const label = typeof r.label === 'string' ? r.label.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
    const mode = r.mode === 'amount' ? 'amount' : 'percent'
    const value = num(r.value)
    if (!label || value === null || value <= 0) continue
    if (mode === 'percent' && value > 100) continue
    out.push({ label, mode, value: round2(value), base: r.base === 'net' ? 'net' : 'gross' })
  }
  return out
}

export function normalizeTerms(body: Record<string, unknown>): ContractTerms {
  return {
    retention_base: body.retention_base === 'net' ? 'net' : 'gross',
    retention_short_percent: pctOrNull(body.retention_short_percent),
    retention_short_days: intOrNull(body.retention_short_days, 3650),
    retention_long_percent: pctOrNull(body.retention_long_percent),
    retention_long_months: intOrNull(body.retention_long_months, 600),
    deductions: normalizeCosts(body.deductions),
  }
}

export function hasTerms(t: ContractTerms) {
  return !!(t.retention_short_percent || t.retention_long_percent || t.deductions.length)
}

export function addDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/** Data + N miesięcy (ostatni dzień miesiąca, gdy dzień nie istnieje). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const total = m - 1 + months
  const ny = y + Math.floor(total / 12)
  const nm = ((total % 12) + 12) % 12
  const last = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate()
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
}

/** Terminy zwrotu kaucji z daty odbioru końcowego (zakończenia projektu). */
export function retentionDueDates(
  t: Pick<ContractTerms, 'retention_short_days' | 'retention_long_months'>,
  endDate: string | null,
) {
  const ok = !!endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
  return {
    short: ok && t.retention_short_days !== null ? addDays(endDate!, t.retention_short_days) : null,
    long: ok && t.retention_long_months !== null ? addMonths(endDate!, t.retention_long_months) : null,
  }
}

export const KIND_LABEL: Record<DeductionKind, string> = {
  retention_short: 'Kaucja krótkoterminowa (należyte wykonanie)',
  retention_long: 'Kaucja długoterminowa (rękojmia)',
  cost: 'Koszty budowy',
  other: 'Inne potrącenie',
}

/** Potrącenia, jakie wg umowy kontrahent zrobi z danej faktury. */
export function expectedDeductions(
  t: ContractTerms,
  invoice: { gross: number; net: number | null },
  endDate: string | null = null,
): DeductionLine[] {
  const baseOf = (b: Base) => (b === 'net' && invoice.net !== null ? invoice.net : invoice.gross)
  const due = retentionDueDates(t, endDate)
  const lines: DeductionLine[] = []
  if (t.retention_short_percent) {
    lines.push({
      kind: 'retention_short',
      label: `${KIND_LABEL.retention_short} ${t.retention_short_percent}%`,
      amount: round2((baseOf(t.retention_base) * t.retention_short_percent) / 100),
      due_date: due.short,
    })
  }
  if (t.retention_long_percent) {
    lines.push({
      kind: 'retention_long',
      label: `${KIND_LABEL.retention_long} ${t.retention_long_percent}%`,
      amount: round2((baseOf(t.retention_base) * t.retention_long_percent) / 100),
      due_date: due.long,
    })
  }
  for (const c of t.deductions) {
    const amount = c.mode === 'percent' ? round2((baseOf(c.base) * c.value) / 100) : round2(c.value)
    lines.push({
      kind: 'cost',
      label: c.mode === 'percent' ? `${c.label} ${c.value}%` : c.label,
      amount,
      due_date: null,
    })
  }
  return lines.filter(l => l.amount > 0)
}

export const sumLines = (lines: Pick<DeductionLine, 'amount'>[]) =>
  round2(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0))

/**
 * Porównuje niedopłatę (brutto − wpłaty) z tym, co wynika z umowy.
 *  - matches: niedopłata równa potrąceniom z umowy (z tolerancją 1 zł na zaokrąglenia),
 *  - unexplained > 0: kontrahent zapłacił mniej, niż tłumaczy umowa (reszta zostaje do zapłaty),
 *  - unexplained < 0: potrącił mniej, niż przewiduje umowa.
 */
export function compareShortfall(lines: DeductionLine[], shortfall: number, tolerance = 1) {
  const expected = sumLines(lines)
  const diff = round2(shortfall - expected)
  return { expected, shortfall: round2(shortfall), unexplained: diff, matches: Math.abs(diff) <= tolerance }
}

/** Kwota przelewu, jakiej należy się spodziewać po potrąceniach z umowy. */
export function expectedTransfer(gross: number, lines: DeductionLine[]) {
  return round2(gross - sumLines(lines))
}

/** Linie z formularza (po ręcznych poprawkach): tylko poprawne, dodatnie kwoty. */
export function normalizeLines(v: unknown): DeductionLine[] {
  if (!Array.isArray(v)) return []
  const kinds: DeductionKind[] = ['retention_short', 'retention_long', 'cost', 'other']
  const out: DeductionLine[] = []
  for (const raw of v.slice(0, 30)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const kind = kinds.includes(r.kind as DeductionKind) ? (r.kind as DeductionKind) : 'other'
    const amount = num(r.amount)
    if (amount === null || amount <= 0) continue
    const label = (typeof r.label === 'string' && r.label.trim() ? r.label.trim() : KIND_LABEL[kind]).slice(0, 160)
    const due = typeof r.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.due_date) ? r.due_date : null
    out.push({ kind, label, amount: round2(amount), due_date: kind.startsWith('retention') ? due : null })
  }
  return out
}
