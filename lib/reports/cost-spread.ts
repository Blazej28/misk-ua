/**
 * Rozkładanie kosztów na miesiące (zestawienia w panelu klienta).
 *
 * Sposób rozłożenia kosztu:
 *  - one_time: jednorazowy, cały koszt w miesiącu faktury (np. materiały, naprawa),
 *  - monthly:  stały miesięczny, faktura dotyczy jednego miesiąca i co miesiąc przychodzi nowa (np. czynsz biura),
 *  - spread:   rozłożony na N miesięcy od początku okresu (np. polisa roczna = 12 miesięcy).
 *
 * Ustawienie na fakturze wygrywa z ustawieniem kategorii; bez ustawień przyjmujemy wartość domyślną z nazwy kategorii.
 */

import { round2 } from '@/lib/utils'

export type SpreadMode = 'one_time' | 'monthly' | 'spread'

export const SPREAD_MODES: SpreadMode[] = ['one_time', 'monthly', 'spread']
export const SPREAD_LABEL: Record<SpreadMode, string> = {
  one_time: 'Jednorazowy',
  monthly: 'Stały miesięczny',
  spread: 'Rozłożony na miesiące',
}
export const MAX_SPREAD_MONTHS = 60

export interface SpreadSetting {
  mode: SpreadMode
  months: number
}

export function isSpreadMode(v: unknown): v is SpreadMode {
  return typeof v === 'string' && (SPREAD_MODES as string[]).includes(v)
}

export function clampMonths(v: unknown, fallback = 12): number {
  const n = Math.floor(Number(v))
  if (!Number.isFinite(n) || n < 1) return fallback
  return Math.min(MAX_SPREAD_MONTHS, n)
}

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')

/** Wartość domyślna z nazwy kategorii, gdy nikt jej nie ustawił. */
export function suggestSpread(categoryName: string | null | undefined): SpreadSetting {
  const n = norm(categoryName ?? '')
  if (!n) return { mode: 'one_time', months: 1 }
  if (/ubezpiecz|polis|\boc\b|\bac\b|licencj|abonament roczn|subskrypcj/.test(n)) return { mode: 'spread', months: 12 }
  if (
    /najem|najm|czynsz|dzierzaw|leasing|biuro|media|telekom|telefon|internet|prad|energi|\bgaz|ksiegow|uslugi prawne|zus|pit-4|wynagrodz|oprogramow|abonament|oplaty bankowe|\brata\b/.test(
      n,
    )
  )
    return { mode: 'monthly', months: 1 }
  return { mode: 'one_time', months: 1 }
}

/** Ustawienie dla kosztu: faktura → kategoria → domyślne z nazwy kategorii. */
export function resolveSpread(
  invoice: { mode?: string | null; months?: number | null } | null | undefined,
  category: { mode?: string | null; months?: number | null; name?: string | null } | null | undefined,
): SpreadSetting & { source: 'invoice' | 'category' | 'default' } {
  if (invoice && isSpreadMode(invoice.mode)) {
    return {
      mode: invoice.mode,
      months: invoice.mode === 'spread' ? clampMonths(invoice.months) : 1,
      source: 'invoice',
    }
  }
  if (category && isSpreadMode(category.mode)) {
    return {
      mode: category.mode,
      months: category.mode === 'spread' ? clampMonths(category.months) : 1,
      source: 'category',
    }
  }
  return { ...suggestSpread(category?.name), source: 'default' }
}

/** 'YYYY-MM' z daty 'YYYY-MM-DD'. */
export const monthOf = (date: string) => date.slice(0, 7)

export function addMonths(month: string, k: number): string {
  const [y, m] = month.split('-').map(Number)
  const idx = y * 12 + (m - 1) + k
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`
}

/** Miesiące od..do włącznie ('YYYY-MM'). */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  for (let m = from; m <= to && out.length < 1200; m = addMonths(m, 1)) out.push(m)
  return out
}

/** Kwota kosztu rozpisana na miesiące; grosze z dzielenia trafiają do ostatniego miesiąca. */
export function allocate(amount: number, startMonth: string, s: SpreadSetting): { month: string; amount: number }[] {
  if (s.mode !== 'spread' || s.months <= 1) return [{ month: startMonth, amount: round2(amount) }]
  const part = Math.floor((amount / s.months) * 100) / 100
  const out = Array.from({ length: s.months }, (_, i) => ({ month: addMonths(startMonth, i), amount: part }))
  out[out.length - 1].amount = round2(amount - part * (s.months - 1))
  return out
}

/** Jeden koszt (faktura albo pozycja faktury podzielonej) do zestawień. */
export interface CostItem {
  invoice_id: string
  invoice_number: string | null
  seller_name: string | null
  /** Data wystawienia faktury */
  date: string
  /** Początek okresu (np. ochrony polisy); domyślnie data faktury */
  start: string
  net: number
  category_id: string | null
  /** Zakres prac (invoice_scopes); brak = bez zakresu */
  scope_id?: string | null
  project_id: string | null
  /** Pozycja faktury podzielonej na pozycje („KILKA”) */
  split?: boolean
  spread: SpreadSetting & { source: 'invoice' | 'category' | 'default' }
}

export interface CategoryInfo {
  id: string
  name: string
  color: string
}

export const NO_CATEGORY = { id: 'none', name: 'Bez kategorii', color: 'slate' }
export const NO_SCOPE = { id: 'none', name: 'Bez zakresu', color: 'slate' }

/** Koszty z wybranym zakresem: 'all' = wszystkie, 'none' = bez zakresu, id = ten zakres. */
export function filterByScope(items: CostItem[], scope: string | null | undefined): CostItem[] {
  if (!scope || scope === 'all') return items
  if (scope === 'none') return items.filter(it => !it.scope_id)
  return items.filter(it => it.scope_id === scope)
}

/** Wydatki według zakresu w okresie (po dacie faktury), netto, od największej. */
export function expensesByScope(items: CostItem[], scopes: CategoryInfo[], from: string, to: string) {
  return expensesBy(items, scopes, from, to, it => it.scope_id ?? null, NO_SCOPE)
}

/** Wydatki według kategorii w okresie (po dacie faktury), netto, od największej. */
export function expensesByCategory(items: CostItem[], categories: CategoryInfo[], from: string, to: string) {
  return expensesBy(items, categories, from, to, it => it.category_id, NO_CATEGORY)
}

function expensesBy(
  items: CostItem[],
  groups: CategoryInfo[],
  from: string,
  to: string,
  key: (it: CostItem) => string | null,
  none: CategoryInfo,
) {
  const byId = new Map(groups.map(c => [c.id, c]))
  const rows = new Map<
    string,
    { id: string; name: string; color: string; net: number; invoices: Set<string>; project: number; overhead: number }
  >()
  const invoices = new Set<string>()
  for (const it of items) {
    if (it.date < from || it.date > to) continue
    const k = key(it)
    const cat = (k && byId.get(k)) || none
    const r = rows.get(cat.id) ?? {
      id: cat.id,
      name: cat.name,
      color: cat.color,
      net: 0,
      invoices: new Set<string>(),
      project: 0,
      overhead: 0,
    }
    r.net += it.net
    // Liczba faktur, nie pozycji: faktura podzielona na pozycje liczy się raz w każdej swojej grupie
    r.invoices.add(it.invoice_id)
    if (it.project_id) r.project += it.net
    else r.overhead += it.net
    rows.set(cat.id, r)
    invoices.add(it.invoice_id)
  }
  const list = [...rows.values()].map(({ invoices: inv, ...r }) => ({
    ...r,
    count: inv.size,
    net: round2(r.net),
    project: round2(r.project),
    overhead: round2(r.overhead),
  }))
  const total = round2(list.reduce((s, r) => s + r.net, 0))
  return {
    total,
    invoiceCount: invoices.size,
    rows: list
      .map(r => ({ ...r, share: total ? Math.round((r.net / total) * 1000) / 10 : 0 }))
      .sort((a, b) => b.net - a.net),
  }
}

export type GroupField = 'category' | 'scope'
export type CostPart = 'all' | 'project' | 'overhead'

/**
 * Faktury jednego wiersza zestawienia wydatków (np. kategorii „Paliwo” albo „Bez kategorii”) w okresie:
 * jedna pozycja na fakturę, kwota = suma jej kosztów w tej grupie (faktura podzielona: tylko pasujące pozycje).
 * part: wszystkie, tylko przypisane do projektów albo tylko koszty ogólne.
 */
export function invoicesInGroup(
  items: CostItem[],
  opts: { field: GroupField; key: string; from: string; to: string; part?: CostPart },
) {
  const keyOf = (it: CostItem) => (opts.field === 'scope' ? (it.scope_id ?? null) : it.category_id) ?? 'none'
  const out = new Map<
    string,
    {
      invoice_id: string
      invoice_number: string | null
      seller_name: string | null
      date: string
      net: number
      lines: number
      split: boolean
      category_id: string | null
      scope_id: string | null
      project_ids: Set<string>
      overhead: boolean
    }
  >()
  for (const it of items) {
    if (it.date < opts.from || it.date > opts.to) continue
    if (keyOf(it) !== opts.key) continue
    if (opts.part === 'project' && !it.project_id) continue
    if (opts.part === 'overhead' && it.project_id) continue
    const r = out.get(it.invoice_id) ?? {
      invoice_id: it.invoice_id,
      invoice_number: it.invoice_number,
      seller_name: it.seller_name,
      date: it.date,
      net: 0,
      lines: 0,
      split: !!it.split,
      category_id: it.category_id,
      scope_id: it.scope_id ?? null,
      project_ids: new Set<string>(),
      overhead: false,
    }
    r.net += it.net
    r.lines += 1
    if (it.project_id) r.project_ids.add(it.project_id)
    else r.overhead = true
    out.set(it.invoice_id, r)
  }
  const rows = [...out.values()]
    .map(({ project_ids, ...r }) => ({ ...r, net: round2(r.net), project_ids: [...project_ids] }))
    .sort((a, b) => b.date.localeCompare(a.date) || b.net - a.net)
  return { rows, total: round2(rows.reduce((s, r) => s + r.net, 0)) }
}

/**
 * Średni miesięczny koszt ogólny (koszty bez projektu) w roku: każdy koszt rozpisany na miesiące
 * według swojego ustawienia, potem suma roku / 12.
 */
export function overheadForYear(items: CostItem[], categories: CategoryInfo[], year: number, todayMonth?: string) {
  const months = monthsBetween(`${year}-01`, `${year}-12`)
  const byId = new Map(categories.map(c => [c.id, c]))
  const perMonth = new Map(months.map(m => [m, { month: m, fixed: 0, oneTime: 0 }]))
  const perCat = new Map<
    string,
    { id: string; name: string; color: string; year: number; fixed: number; oneTime: number }
  >()
  for (const it of items) {
    if (it.project_id) continue
    const cat = (it.category_id && byId.get(it.category_id)) || NO_CATEGORY
    const fixed = it.spread.mode !== 'one_time'
    for (const a of allocate(it.net, monthOf(it.start), it.spread)) {
      const pm = perMonth.get(a.month)
      if (!pm) continue
      if (fixed) pm.fixed += a.amount
      else pm.oneTime += a.amount
      const r = perCat.get(cat.id) ?? { id: cat.id, name: cat.name, color: cat.color, year: 0, fixed: 0, oneTime: 0 }
      r.year += a.amount
      if (fixed) r.fixed += a.amount
      else r.oneTime += a.amount
      perCat.set(cat.id, r)
    }
  }
  const monthRows = [...perMonth.values()].map(m => ({
    month: m.month,
    fixed: round2(m.fixed),
    oneTime: round2(m.oneTime),
    total: round2(m.fixed + m.oneTime),
  }))
  const total = round2(monthRows.reduce((s, m) => s + m.total, 0))
  const fixed = round2(monthRows.reduce((s, m) => s + m.fixed, 0))
  // Bieżący rok: średnia też z miesięcy, które już minęły (łącznie z bieżącym)
  const elapsed = todayMonth && todayMonth.startsWith(String(year)) ? Number(todayMonth.slice(5, 7)) : 12
  const elapsedTotal = round2(monthRows.slice(0, elapsed).reduce((s, m) => s + m.total, 0))
  return {
    year,
    months: monthRows,
    total,
    fixed,
    oneTime: round2(total - fixed),
    /** Średnia roczna w przeliczeniu na miesiąc: suma roku / 12 */
    avgMonthly: round2(total / 12),
    avgFixed: round2(fixed / 12),
    avgOneTime: round2((total - fixed) / 12),
    /** Średnia z miesięcy, które już minęły (dla bieżącego roku) */
    elapsedMonths: elapsed,
    avgElapsed: elapsed ? round2(elapsedTotal / elapsed) : 0,
    categories: [...perCat.values()]
      .map(r => ({
        ...r,
        year: round2(r.year),
        fixed: round2(r.fixed),
        oneTime: round2(r.oneTime),
        avgMonthly: round2(r.year / 12),
      }))
      .sort((a, b) => b.year - a.year),
  }
}

export interface ProjectRevenue {
  project_id: string
  net: number
}

/** Opłacalność projektów: przychody netto, koszty netto, marża i marża %. */
export function projectProfitability(
  projects: {
    id: string
    name: string
    status: string
    buyer_name: string | null
    start_date: string | null
    end_date: string | null
  }[],
  revenues: ProjectRevenue[],
  items: CostItem[],
) {
  const rev = new Map<string, { net: number; count: number }>()
  for (const r of revenues) {
    const x = rev.get(r.project_id) ?? { net: 0, count: 0 }
    x.net += r.net
    x.count += 1
    rev.set(r.project_id, x)
  }
  const cost = new Map<string, { net: number; invoices: Set<string>; byCat: Map<string, number> }>()
  for (const it of items) {
    if (!it.project_id) continue
    const x = cost.get(it.project_id) ?? { net: 0, invoices: new Set<string>(), byCat: new Map<string, number>() }
    x.net += it.net
    x.invoices.add(it.invoice_id)
    const k = it.category_id ?? 'none'
    x.byCat.set(k, (x.byCat.get(k) ?? 0) + it.net)
    cost.set(it.project_id, x)
  }
  const rows = projects.map(p => {
    const r = rev.get(p.id)
    const c = cost.get(p.id)
    const revenue = round2(r?.net ?? 0)
    const costs = round2(c?.net ?? 0)
    const margin = round2(revenue - costs)
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      buyer_name: p.buyer_name,
      start_date: p.start_date,
      end_date: p.end_date,
      revenue,
      revenueCount: r?.count ?? 0,
      costs,
      costCount: c?.invoices.size ?? 0,
      margin,
      marginPct: revenue ? Math.round((margin / revenue) * 1000) / 10 : null,
      costByCategory: [...(c?.byCat ?? new Map<string, number>())]
        .map(([id, net]) => ({ id, net: round2(net) }))
        .sort((a, b) => b.net - a.net),
    }
  })
  const revenue = round2(rows.reduce((s, r) => s + r.revenue, 0))
  const costs = round2(rows.reduce((s, r) => s + r.costs, 0))
  return {
    // W trakcie na górze, potem zakończone i rozliczone; w każdej grupie alfabetycznie
    rows: rows.sort(
      (a, b) =>
        Number(a.status !== 'active') - Number(b.status !== 'active') ||
        a.name.localeCompare(b.name, 'pl', { sensitivity: 'base' }),
    ),
    totals: {
      revenue,
      costs,
      margin: round2(revenue - costs),
      marginPct: revenue ? Math.round(((revenue - costs) / revenue) * 1000) / 10 : null,
    },
  }
}
