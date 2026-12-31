import { getVatRate } from '@/lib/invoicing/vat'
import { round2 } from '@/lib/utils'

/**
 * Receptury i koszt dania – część czysta (bez bazy).
 * Receptura = składniki na podaną ilość (np. 10 porcji). Składnik to towar z magazynu (cena z ostatniej faktury),
 * inna receptura (półprodukt, np. sos) albo rzecz z ceną wpisaną ręcznie.
 */

export const UNITS = ['g', 'dag', 'kg', 'ml', 'l', 'szt.', 'porcja'] as const
export type Unit = (typeof UNITS)[number]
const SCALE: Record<string, [group: string, factor: number]> = {
  g: ['masa', 1],
  gr: ['masa', 1],
  dag: ['masa', 10],
  dkg: ['masa', 10],
  kg: ['masa', 1000],
  ml: ['objetosc', 1],
  l: ['objetosc', 1000],
  litr: ['objetosc', 1000],
  ltr: ['objetosc', 1000],
  szt: ['sztuki', 1],
  sztuka: ['sztuki', 1],
  porcja: ['porcje', 1],
}
export const isUnit = (v: unknown): v is Unit => (UNITS as readonly unknown[]).includes(v)
const unitKey = (u: string) => u.trim().toLowerCase().replace(/\.$/, '')

/** Przelicza ilość między jednostkami tej samej miary (g ↔ kg, ml ↔ l). null = nie da się bez dodatkowej informacji. */
export function convert(qty: number, from: string, to: string): number | null {
  const [a, b] = [unitKey(from), unitKey(to)]
  if (a === b) return qty
  const [x, y] = [SCALE[a], SCALE[b]]
  return x && y && x[0] === y[0] ? (qty * x[1]) / y[1] : null
}

export interface Ingredient {
  item_id: string | null
  recipe_id: string | null
  name: string
  qty: number
  unit: string
  /** Ubytek przy obróbce w procentach (obieranie, odparowanie): kupić trzeba więcej, niż trafia do dania */
  waste: number
  /** Cena netto za price_unit, gdy składnika nie ma w magazynie */
  price: number | null
  price_unit: string | null
  /** Ile jest w jednym opakowaniu z magazynu, np. 1 szt. = 500 g */
  pack_qty: number | null
  pack_unit: string | null
}

export interface Recipe {
  id: string
  name: string
  category: string | null
  yield_qty: number
  yield_unit: string
  /** Cena sprzedaży brutto za jednostkę (porcję); null = półprodukt */
  sale_price: number | null
  vat_rate: string
  /** Do jakiego udziału kosztu składników w cenie netto dążysz (procent) */
  target: number
  ingredients: Ingredient[]
  notes: string | null
  active: boolean
}

export interface StockItem {
  id: string
  name: string
  unit: string
  /** Cena netto za jednostkę z ostatniej faktury (albo średnia) */
  price: number | null
  stock: number
  /** Ukryty w magazynie: nie ma go na liście do dodania, ale dalej liczy się w recepturach */
  hidden?: boolean
}

export interface Book {
  items: Map<string, StockItem>
  recipes: Map<string, Recipe>
}
export const book = (items: StockItem[], recipes: Recipe[]): Book => ({
  items: new Map(items.map(i => [i.id, i])),
  recipes: new Map(recipes.map(r => [r.id, r])),
})

export type Problem = 'price' | 'unit' | 'missing' | 'loop'
export const PROBLEM_LABEL: Record<Problem, string> = {
  price: 'brak ceny',
  unit: 'podaj, ile jest w opakowaniu',
  missing: 'nie ma już tego składnika',
  loop: 'receptura zawiera samą siebie',
}

/** Ile kupić, żeby po ubytku zostało qty. */
export const grossQty = (i: Pick<Ingredient, 'qty' | 'waste'>) => i.qty / (1 - Math.min(Math.max(i.waste, 0), 95) / 100)

/** Ilość składnika w jednostce towaru z magazynu (wprost albo przez zawartość opakowania). */
export function stockQty(i: Ingredient, itemUnit: string): number | null {
  const qty = grossQty(i)
  const direct = convert(qty, i.unit, itemUnit)
  if (direct !== null) return direct
  if (!i.pack_qty || !i.pack_unit) return null
  const packed = convert(qty, i.unit, i.pack_unit)
  return packed === null ? null : packed / i.pack_qty
}

export function ingredientCost(
  i: Ingredient,
  b: Book,
  path: readonly string[] = [],
): { cost: number; problem: Problem | null } {
  const bad = (problem: Problem) => ({ cost: 0, problem })
  if (i.recipe_id) {
    const r = b.recipes.get(i.recipe_id)
    if (!r) return bad('missing')
    if (path.includes(r.id)) return bad('loop')
    const c = recipeCost(r, b, path)
    const qty = convert(grossQty(i), i.unit, r.yield_unit)
    if (qty === null) return bad('unit')
    return { cost: c.perUnit * qty, problem: c.problems.length ? c.problems[0].problem : null }
  }
  if (i.item_id) {
    const it = b.items.get(i.item_id)
    if (!it) return bad('missing')
    const qty = stockQty(i, it.unit)
    if (qty === null) return bad('unit')
    return it.price === null ? bad('price') : { cost: it.price * qty, problem: null }
  }
  if (i.price === null) return bad('price')
  const qty = convert(grossQty(i), i.unit, i.price_unit ?? i.unit)
  return qty === null ? bad('unit') : { cost: i.price * qty, problem: null }
}

/** Koszt składników netto: całej receptury i jednej porcji. problems = składniki, których nie da się wycenić. */
export function recipeCost(
  r: Pick<Recipe, 'id' | 'ingredients' | 'yield_qty'>,
  b: Book,
  path: readonly string[] = [],
): { total: number; perUnit: number; problems: { name: string; problem: Problem }[] } {
  let total = 0
  const problems: { name: string; problem: Problem }[] = []
  for (const i of r.ingredients) {
    const c = ingredientCost(i, b, [...path, r.id])
    total += c.cost
    if (c.problem) problems.push({ name: i.name, problem: c.problem })
  }
  return { total, perUnit: r.yield_qty > 0 ? total / r.yield_qty : 0, problems }
}

export const netPrice = (gross: number, vat: string) => gross / (1 + getVatRate(vat).percent / 100)

/** Udział kosztu składników w cenie netto (food cost) i zysk brutto na porcji. */
export function margin(perUnit: number, salePrice: number | null, vat: string) {
  if (!salePrice) return null
  const net = netPrice(salePrice, vat)
  return { foodCost: Math.round((perUnit / net) * 1000) / 10, profit: round2(net - perUnit) }
}

/** Cena brutto, przy której koszt składników to najwyżej target procent ceny netto. */
export const suggestedPrice = (perUnit: number, target: number, vat: string) =>
  target > 0 ? round2((perUnit / (target / 100)) * (1 + getVatRate(vat).percent / 100)) : 0

/** Zużycie towarów z magazynu na podaną liczbę porcji (razem z półproduktami), w jednostkach magazynu. */
export function consumption(r: Recipe, portions: number, b: Book, path: readonly string[] = []): Map<string, number> {
  const out = new Map<string, number>()
  if (path.includes(r.id) || !(r.yield_qty > 0)) return out
  const share = portions / r.yield_qty
  const add = (id: string, qty: number) => out.set(id, (out.get(id) ?? 0) + qty)
  for (const i of r.ingredients) {
    if (i.recipe_id) {
      const sub = b.recipes.get(i.recipe_id)
      const qty = sub ? convert(grossQty(i), i.unit, sub.yield_unit) : null
      if (sub && qty !== null) for (const [id, q] of consumption(sub, qty * share, b, [...path, r.id])) add(id, q)
    } else if (i.item_id) {
      const it = b.items.get(i.item_id)
      const qty = it ? stockQty(i, it.unit) : null
      if (qty !== null) add(i.item_id, qty * share)
    }
  }
  return out
}

export interface SaleLine {
  recipe_id: string
  name: string
  portions: number
  /** Cena brutto, VAT i koszt porcji z dnia zapisu: późniejsza zmiana receptury nie zmienia historii */
  price: number
  vat_rate: string
  cost: number
}
export interface RecipeSale {
  id: string
  sale_date: string
  lines: SaleLine[]
}

export function saleTotals(lines: SaleLine[]) {
  const net = lines.reduce((s, l) => s + l.portions * netPrice(l.price, l.vat_rate), 0)
  const cost = lines.reduce((s, l) => s + l.portions * l.cost, 0)
  return {
    portions: lines.reduce((s, l) => s + l.portions, 0),
    net: round2(net),
    cost: round2(cost),
    foodCost: net > 0 ? Math.round((cost / net) * 1000) / 10 : null,
  }
}
