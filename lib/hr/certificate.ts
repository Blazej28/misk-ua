/** Zaświadczenie o zatrudnieniu i wynagrodzeniu – czyste funkcje (średnia z list płac, płeć z PESEL). */

import { round2 } from '@/lib/utils'

export interface PayRow {
  /** miesiąc, za który wypłacono (YYYY-MM) */
  month: string
  gross: number
  net: number
}

/** Kobieta, gdy przedostatnia cyfra PESEL parzysta; null bez PESEL. */
export function isFemale(pesel: string | null | undefined): boolean | null {
  const p = (pesel ?? '').replace(/\D/g, '')
  if (p.length !== 11) return null
  return Number(p[9]) % 2 === 0
}

/** Sumuje wypłaty po miesiącach i liczy średnią z ostatnich `months` pełnych miesięcy z wypłatą. */
export function averagePay(rows: PayRow[], months: number): { months: PayRow[]; avgGross: number; avgNet: number } {
  const by = new Map<string, PayRow>()
  for (const r of rows) {
    const cur = by.get(r.month) ?? { month: r.month, gross: 0, net: 0 }
    cur.gross = round2(cur.gross + (Number(r.gross) || 0))
    cur.net = round2(cur.net + (Number(r.net) || 0))
    by.set(r.month, cur)
  }
  const list = [...by.values()].sort((a, b) => b.month.localeCompare(a.month)).slice(0, Math.max(1, months))
  const n = list.length || 1
  return {
    months: list.sort((a, b) => a.month.localeCompare(b.month)),
    avgGross: round2(list.reduce((s, r) => s + r.gross, 0) / n),
    avgNet: round2(list.reduce((s, r) => s + r.net, 0) / n),
  }
}

/** Wymiar etatu z liczby godzin tygodniowo (40 h = pełny). */
export function fteLabel(hoursPerWeek: number | null | undefined): string {
  const h = Number(hoursPerWeek) || 40
  if (h >= 40) return 'pełnym wymiarze czasu pracy'
  const map: Record<number, string> = { 20: '1/2', 30: '3/4', 10: '1/4', 32: '4/5', 24: '3/5', 16: '2/5' }
  return `wymiarze ${map[h] ?? `${h}/40`} etatu`
}
