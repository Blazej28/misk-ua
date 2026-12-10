/**
 * Budżet projektu – część bez bazy (liczenie planu i wykonania, czyszczenie danych z formularza).
 * Wykonanie pozycji liczy się z kosztów projektu według reguły pozycji (source):
 *   category – faktury / pozycje faktur z tą kategorią kosztów,
 *   scope    – faktury / pozycje faktur z tym zakresem prac,
 *   expenses – wydatki bez faktur,
 *   journal  – rachunki z dziennika budowy przeniesione do kosztów,
 *   labor    – robocizna z dziennika (szacunek: godziny × stawki),
 *   manual   – kwota wpisana ręcznie.
 * Każdy koszt liczy się raz: trafia do pierwszej pasującej pozycji (wg kolejności), reszta do „bez pozycji”.
 */
import { calcCosting, cleanItemCosting, cleanOfferCosting, DEFAULT_COSTING } from './costing'
import type { OfferItem } from './offers'

export const BUDGET_SOURCES = ['category', 'scope', 'expenses', 'journal', 'labor', 'manual'] as const
export type BudgetSource = (typeof BUDGET_SOURCES)[number]

export interface BudgetLine {
  id: string
  project_id: string
  name: string
  source: BudgetSource
  category_id: string | null
  scope_id: string | null
  planned_amount: number
  actual_manual: number | null
  sale_amount: number | null
  quantity: number | null
  unit: string | null
  offer_id: string | null
  sort_order: number
  notes: string | null
}

/** Jeden koszt projektu (faktura, pozycja faktury, wydatek bez faktury, rachunki z dziennika). */
export interface CostEntry {
  key: string
  kind: 'invoice' | 'expense' | 'journal'
  net: number
  category_id: string | null
  scope_id: string | null
  label: string
  date?: string | null
  href?: string | null
}

export interface BudgetRow extends BudgetLine {
  actual: number
  remaining: number
  /** Wykonanie w % planu; null, gdy plan = 0 */
  pct: number | null
  over: boolean
  entries: CostEntry[]
}

export interface BudgetResult {
  rows: BudgetRow[]
  unassigned: { total: number; entries: CostEntry[] }
  plannedCost: number
  actualCost: number
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

function matches(line: BudgetLine, e: CostEntry): boolean {
  switch (line.source) {
    case 'category':
      return e.kind === 'invoice' && !!line.category_id && e.category_id === line.category_id
    case 'scope':
      return e.kind === 'invoice' && !!line.scope_id && e.scope_id === line.scope_id
    case 'expenses':
      return e.kind === 'expense'
    case 'journal':
      return e.kind === 'journal'
    default:
      return false
  }
}

export function sortLines<T extends Pick<BudgetLine, 'sort_order' | 'name'>>(lines: T[]): T[] {
  return [...lines].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'pl'))
}

/** Plan i wykonanie pozycji. laborEstimate = robocizna z dziennika (liczy się tylko w pierwszej pozycji „labor”). */
export function computeBudget(lines: BudgetLine[], entries: CostEntry[], laborEstimate = 0): BudgetResult {
  const ordered = sortLines(lines)
  const byLine = new Map<string, CostEntry[]>(ordered.map(l => [l.id, []]))
  const unassigned: CostEntry[] = []
  for (const e of entries) {
    const line = ordered.find(l => matches(l, e))
    if (line) byLine.get(line.id)!.push(e)
    else unassigned.push(e)
  }
  const firstLabor = ordered.find(l => l.source === 'labor')?.id
  const rows: BudgetRow[] = ordered.map(l => {
    const own = byLine.get(l.id) ?? []
    const actual = r2(
      l.source === 'manual'
        ? Number(l.actual_manual) || 0
        : l.source === 'labor'
          ? l.id === firstLabor
            ? laborEstimate
            : 0
          : own.reduce((s, e) => s + e.net, 0),
    )
    const planned = r2(Number(l.planned_amount) || 0)
    return {
      ...l,
      planned_amount: planned,
      actual,
      remaining: r2(planned - actual),
      pct: planned > 0 ? Math.round((actual / planned) * 1000) / 10 : null,
      over: actual > planned + 0.004 && (planned > 0 || actual > 0),
      entries: own,
    }
  })
  const unassignedTotal = r2(unassigned.reduce((s, e) => s + e.net, 0))
  const plannedCost = r2(rows.reduce((s, r) => s + r.planned_amount, 0))
  const actualCost = r2(rows.reduce((s, r) => s + r.actual, 0) + unassignedTotal)
  return { rows, unassigned: { total: unassignedTotal, entries: unassigned }, plannedCost, actualCost }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const uuidOrNull = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null)
const textOrNull = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)

/** Liczba z formularza („1 234,50”); null, gdy puste albo niepoprawne. */
export function amountOrNull(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/[\s ]/g, '').replace(',', '.') : ''
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? r2(n) : null
}

/** Pola pozycji budżetu z body żądania; null, gdy brak nazwy. */
export function cleanBudgetLine(body: Record<string, unknown>) {
  const name = textOrNull(body.name, 200)
  if (!name) return null
  const source: BudgetSource = (BUDGET_SOURCES as readonly string[]).includes(String(body.source)) ? (body.source as BudgetSource) : 'manual'
  const planned = amountOrNull(body.planned_amount)
  const qty = amountOrNull(body.quantity)
  return {
    name,
    source,
    category_id: source === 'category' ? uuidOrNull(body.category_id) : null,
    scope_id: source === 'scope' ? uuidOrNull(body.scope_id) : null,
    planned_amount: planned !== null && planned > 0 ? planned : 0,
    actual_manual: source === 'manual' ? amountOrNull(body.actual_manual) : null,
    quantity: qty,
    unit: textOrNull(body.unit, 20),
    notes: textOrNull(body.notes, 1000),
  }
}

/** Pozycje budżetu z pozycji oferty: plan kosztu z kalkulacji (materiał ze stratami + robocizna) × ilość. */
export function linesFromOffer(offer: { id: string; items: unknown; costing?: unknown }) {
  const items = Array.isArray(offer.items) ? (offer.items as OfferItem[]) : []
  const settings = cleanOfferCosting(offer.costing) ?? DEFAULT_COSTING
  return items
    .filter(it => it && typeof it.name === 'string' && it.name.trim())
    .map((it, i) => {
      const qty = amountOrNull(it.quantity) ?? 1
      const price = amountOrNull(it.unit_price) ?? 0
      const disc = amountOrNull(it.discount_pct) ?? 0
      const sale = r2(qty * price * (1 - disc / 100))
      const c = cleanItemCosting(it.costing)
      const planned = c ? r2(calcCosting(c, settings).direct * qty) : 0
      return {
        name: it.name.trim().slice(0, 200),
        source: 'manual' as BudgetSource,
        planned_amount: planned > 0 ? planned : 0,
        sale_amount: sale,
        quantity: qty,
        unit: textOrNull(it.unit, 20),
        offer_id: offer.id,
        sort_order: i,
      }
    })
}
