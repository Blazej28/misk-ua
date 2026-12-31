import { daysBetween } from '@/lib/aml/core'
import { proportional } from '@/lib/it-projects/invoice-split-core'
import { plCollator } from '@/lib/search-text'

/** Części projektu (projects.parent_id): np. projekt „Tashir”, a w nim budowy, magazyny i noclegi. Czyste funkcje. */

interface Node {
  id: string
  name: string
  parent_id?: string | null
}

/** „Tashir → Magazyn Radom”; projekt bez nadrzędnego (albo gdy nie ma go na liście) zostaje przy swojej nazwie. */
export function projectPath(p: Node, all: Node[]): string {
  const parent = p.parent_id ? all.find(x => x.id === p.parent_id) : undefined
  return parent ? `${parent.name} → ${p.name}` : p.name
}

/** Kolejność listy: projekt, a zaraz pod nim jego części alfabetycznie. */
export function treeOrder<T extends Node>(rows: T[]): { row: T; parts: T[]; isPart: boolean }[] {
  const ids = new Set(rows.map(r => r.id))
  const isPart = (r: T) => !!r.parent_id && ids.has(r.parent_id)
  const parts = new Map<string, T[]>()
  for (const r of rows) if (isPart(r)) parts.set(r.parent_id!, [...(parts.get(r.parent_id!) ?? []), r])
  return rows
    .filter(r => !isPart(r))
    .flatMap(row => {
      const own = [...(parts.get(row.id) ?? [])].sort((a, b) => plCollator.compare(a.name, b.name))
      return [{ row, parts: own, isPart: false }, ...own.map(p => ({ row: p, parts: [], isPart: true }))]
    })
}

export interface Period {
  start: string
  end: string | null
}

/** Osobodni w miesiącu (RRRR-MM): do podziału np. faktury za nocleg według tego, ilu ludzi gdzie pracowało. */
export function personDays(periods: Period[], month: string): number {
  const from = `${month}-01`
  const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
  return periods.reduce((sum, p) => {
    const a = p.start > from ? p.start : from
    const b = p.end && p.end < to ? p.end : to
    return b < a ? sum : sum + daysBetween(a, b) + 1
  }, 0)
}

/** Podpowiedź kwot: po równo albo według osobodni w miesiącu. */
export function suggestShares(
  net: number,
  parts: { id: string; periods: Period[] }[],
  by: 'equal' | 'people',
  month: string,
): Record<string, number> {
  const amounts = proportional(
    net,
    parts.map(p => (by === 'equal' ? 1 : personDays(p.periods, month))),
  )
  return Object.fromEntries(parts.map((p, i) => [p.id, amounts[i]]))
}

/* ── Kształt odpowiedzi API ── */

export interface ProjectPart {
  id: string
  name: string
  kind: string
  status: string
  buyer_name: string | null
  site_address: string | null
  /** Sprzedaż i koszty netto w zł */
  sales: number
  costs: number
  /** Osoby z Agencji pracy skierowane do tego miejsca (same okresy, bez nazwisk) */
  periods: Period[]
}
/** Koszt przypisany do całego projektu, a nie do części. */
export interface OpenCost {
  invoice_id: string
  number: string | null
  seller: string | null
  issue_date: string | null
  /** Kwota do rozdzielenia netto, w walucie faktury */
  net: number
  currency: string
  /** Faktura rozpisana na prawdziwe pozycje: tu da się ją przypisać tylko w całości */
  by_lines: boolean
}
export interface ProjectPartsData {
  project: { id: string; name: string; company_id: string }
  parts: ProjectPart[]
  open: OpenCost[]
  own: { sales: number; costs: number }
}
