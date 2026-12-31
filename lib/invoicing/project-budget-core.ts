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
import { todayInCountry } from '@/lib/today'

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
  /** Termin etapu (harmonogram); null = bez terminu */
  start_date?: string | null
  end_date?: string | null
  /** Zaawansowanie prac w % (0–100) */
  progress_pct?: number
  /** Kto odpowiada za etap */
  responsible?: string | null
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
  /** Koszt przypięty ręcznie do tej pozycji (project_budget_assignments) */
  assigned?: boolean
}

export interface BudgetRow extends BudgetLine {
  actual: number
  remaining: number
  /** Wykonanie w % planu; null, gdy plan = 0 */
  pct: number | null
  over: boolean
  entries: CostEntry[]
  /** Prognoza kosztu na koniec: wykonanie ÷ zaawansowanie (gdy podane), inaczej większa z kwot plan / wykonanie */
  forecast: number
  /** Stan terminu: late = po terminie i niezakończone, active = trwa, planned = jeszcze się nie zaczęło, done = 100% */
  timing: Timing
}

export type Timing = 'none' | 'planned' | 'active' | 'late' | 'done'

export interface BudgetResult {
  rows: BudgetRow[]
  unassigned: { total: number; entries: CostEntry[] }
  plannedCost: number
  actualCost: number
  /** Prognoza kosztów na koniec (pozycje + koszty bez pozycji) */
  forecastCost: number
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

/**
 * Plan i wykonanie pozycji. laborEstimate = robocizna z dziennika (liczy się tylko w pierwszej pozycji „labor”).
 * assignments = koszty przypięte ręcznie do pozycji (klucz kosztu → id pozycji): liczą się tylko w tej pozycji,
 * także gdy pozycja jest „wpisuję ręcznie” (wtedy wykonanie = kwota wpisana + przypięte koszty).
 */
export function computeBudget(
  lines: BudgetLine[],
  entries: CostEntry[],
  laborEstimate = 0,
  today = todayInCountry(),
  assignments: Map<string, string> = new Map(),
): BudgetResult {
  const ordered = sortLines(lines)
  const byLine = new Map<string, CostEntry[]>(ordered.map(l => [l.id, []]))
  const pinned = new Map<string, CostEntry[]>(ordered.map(l => [l.id, []]))
  const unassigned: CostEntry[] = []
  for (const e of entries) {
    const target = assignments.get(e.key)
    if (target && pinned.has(target)) {
      pinned.get(target)!.push({ ...e, assigned: true })
      continue
    }
    const line = ordered.find(l => matches(l, e))
    if (line) byLine.get(line.id)!.push(e)
    else unassigned.push(e)
  }
  const firstLabor = ordered.find(l => l.source === 'labor')?.id
  const rows: BudgetRow[] = ordered.map(l => {
    const pin = pinned.get(l.id) ?? []
    const own = [...(byLine.get(l.id) ?? []), ...pin]
    const pinSum = pin.reduce((s, e) => s + e.net, 0)
    const actual = r2(
      pinSum +
        (l.source === 'manual'
          ? Number(l.actual_manual) || 0
          : l.source === 'labor'
            ? l.id === firstLabor
              ? laborEstimate
              : 0
            : (byLine.get(l.id) ?? []).reduce((s, e) => s + e.net, 0)),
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
      forecast: forecastOf(planned, actual, Number(l.progress_pct) || 0),
      timing: timingOf(l, today),
    }
  })
  const unassignedTotal = r2(unassigned.reduce((s, e) => s + e.net, 0))
  const plannedCost = r2(rows.reduce((s, r) => s + r.planned_amount, 0))
  const actualCost = r2(rows.reduce((s, r) => s + r.actual, 0) + unassignedTotal)
  const forecastCost = r2(rows.reduce((s, r) => s + r.forecast, 0) + unassignedTotal)
  return { rows, unassigned: { total: unassignedTotal, entries: unassigned }, plannedCost, actualCost, forecastCost }
}

/** Prognoza kosztu pozycji na koniec. */
export function forecastOf(planned: number, actual: number, progress: number): number {
  if (progress >= 100) return r2(actual)
  if (progress > 0 && actual > 0) return r2(Math.max(actual, actual / (progress / 100)))
  return r2(Math.max(planned, actual))
}

export function timingOf(l: Pick<BudgetLine, 'start_date' | 'end_date' | 'progress_pct'>, today: string): Timing {
  const p = Number(l.progress_pct) || 0
  if (p >= 100) return 'done'
  if (!l.start_date && !l.end_date) return 'none'
  if (l.end_date && l.end_date < today) return 'late'
  if (l.start_date && l.start_date > today) return 'planned'
  return 'active'
}

const DAY = 86400000
const toMs = (d: string) => Date.parse(d + 'T00:00:00Z')
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const addDays = (d: string, n: number) => fromMs(toMs(d) + n * DAY)
export const daysBetween = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY)

/** Zakres dat harmonogramu: od najwcześniejszego startu do najpóźniejszego końca (z datami projektu). */
export function scheduleRange(
  lines: Pick<BudgetLine, 'start_date' | 'end_date'>[],
  project?: { start_date?: string | null; end_date?: string | null },
) {
  const ds = [...lines.flatMap(l => [l.start_date, l.end_date]), project?.start_date, project?.end_date]
    .filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
  if (!ds.length) return null
  return { from: ds[0], to: ds[ds.length - 1] }
}

/**
 * Krzywa S: narastająco plan (koszt pozycji rozłożony równo na dni etapu; bez dat – na cały projekt)
 * i wykonanie (koszty wg dat dokumentów) w punktach co tydzień albo co miesiąc.
 */
export function sCurve(
  rows: Pick<BudgetRow, 'planned_amount' | 'start_date' | 'end_date'>[],
  entries: Pick<CostEntry, 'net' | 'date'>[],
  project: { start_date?: string | null; end_date?: string | null },
  today = todayInCountry(),
) {
  const entryDates = entries.map(e => e.date).filter((d): d is string => !!d)
  const range = scheduleRange([...rows, ...entryDates.map(d => ({ start_date: d, end_date: d }))], project)
  if (!range) return []
  const span = Math.max(1, daysBetween(range.from, range.to))
  const step = span > 200 ? 30 : 7
  const points: string[] = []
  for (let d = range.from; d < range.to; d = addDays(d, step)) points.push(d)
  points.push(range.to)
  const planAt = (d: string) =>
    rows.reduce((sum, r) => {
      const a = r.start_date ?? r.end_date ?? range.from
      const b = r.end_date ?? r.start_date ?? range.to
      const from = a <= b ? a : b
      const to = a <= b ? b : a
      if (d < from) return sum
      if (d >= to) return sum + r.planned_amount
      const len = Math.max(1, daysBetween(from, to))
      return sum + (r.planned_amount * daysBetween(from, d)) / len
    }, 0)
  const actualAt = (d: string) => entries.reduce((s, e) => s + ((e.date ?? today) <= d ? e.net : 0), 0)
  return points.map(d => ({ date: d, plan: r2(planAt(d)), actual: d <= today ? r2(actualAt(d)) : null }))
}

/** Plik kalendarza (.ics) z etapami projektu (wydarzenia całodniowe od startu do końca). */
export function budgetIcs(
  projectName: string,
  lines: Pick<BudgetLine, 'id' | 'name' | 'start_date' | 'end_date' | 'responsible' | 'notes'>[],
  stamp = new Date(),
) {
  const esc = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
  const ymd = (d: string) => d.replace(/-/g, '')
  const dtstamp = stamp
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')
  const ev = lines
    .filter(l => l.start_date || l.end_date)
    .map(l => {
      const start = (l.start_date ?? l.end_date)!
      const end = l.end_date && l.end_date >= start ? l.end_date : start
      return [
        'BEGIN:VEVENT',
        `UID:${l.id}@misk-budzet`,
        `DTSTAMP:${dtstamp}`,
        `DTSTART;VALUE=DATE:${ymd(start)}`,
        `DTEND;VALUE=DATE:${ymd(addDays(end, 1))}`,
        `SUMMARY:${esc(`${projectName}: ${l.name}`)}`,
        ...(l.responsible || l.notes
          ? [`DESCRIPTION:${esc([l.responsible, l.notes].filter(Boolean).join(' – '))}`]
          : []),
        'END:VEVENT',
      ].join('\r\n')
    })
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MiSK//Budzet projektu//PL',
      'CALSCALE:GREGORIAN',
      ...ev,
      'END:VCALENDAR',
    ].join('\r\n') + '\r\n'
  )
}

/**
 * Pozycje do skopiowania z innego budżetu: plan × procent, daty przesunięte tak, by najwcześniejszy
 * start wypadł w startDate (gdy podany). Wykonanie i zaawansowanie zaczynają się od zera.
 */
export function copyLines(src: BudgetLine[], opts: { scalePct?: number; startDate?: string | null } = {}) {
  const k = (opts.scalePct ?? 100) / 100
  const first = scheduleRange(src)?.from ?? null
  const shift = opts.startDate && first ? daysBetween(first, opts.startDate) : 0
  const mv = (d: string | null | undefined) => (d ? (shift ? addDays(d, shift) : d) : null)
  return sortLines(src).map((l, i) => ({
    name: l.name,
    source: l.source,
    category_id: l.category_id,
    scope_id: l.scope_id,
    planned_amount: r2((Number(l.planned_amount) || 0) * k),
    actual_manual: null,
    sale_amount: l.sale_amount == null ? null : r2(Number(l.sale_amount) * k),
    quantity: l.quantity,
    unit: l.unit,
    offer_id: null,
    sort_order: i,
    notes: l.notes,
    start_date: mv(l.start_date),
    end_date: mv(l.end_date),
    progress_pct: 0,
    responsible: l.responsible ?? null,
  }))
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
  const source: BudgetSource = (BUDGET_SOURCES as readonly string[]).includes(String(body.source))
    ? (body.source as BudgetSource)
    : 'manual'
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
    ...scheduleFields(body),
  }
}

const dateOrNull = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)

/** Termin, zaawansowanie i osoba (migracja 253); tylko pola wysłane w żądaniu. */
export function scheduleFields(body: Record<string, unknown>) {
  const out: {
    start_date?: string | null
    end_date?: string | null
    progress_pct?: number
    responsible?: string | null
  } = {}
  if ('start_date' in body) out.start_date = dateOrNull(body.start_date)
  if ('end_date' in body) out.end_date = dateOrNull(body.end_date)
  if (out.start_date && out.end_date && out.end_date < out.start_date)
    [out.start_date, out.end_date] = [out.end_date, out.start_date]
  if ('progress_pct' in body) {
    const p = amountOrNull(body.progress_pct)
    out.progress_pct = p === null ? 0 : Math.min(100, Math.max(0, p))
  }
  if ('responsible' in body) out.responsible = textOrNull(body.responsible, 120)
  return out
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
