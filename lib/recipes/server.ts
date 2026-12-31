import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { getCompanyModules } from '@/lib/modules/server'
import { isLineVat } from '@/lib/service-orders/core'
import { parseRequestKey } from '@/lib/http/request-key'
import { round2 } from '@/lib/utils'
import { isDate, isUuid, num, str } from '@/lib/vehicle-history/core'
import { loadWarehouse } from '@/lib/warehouse/store'
import {
  book,
  consumption,
  isUnit,
  recipeCost,
  type Ingredient,
  type Recipe,
  type RecipeSale,
  type SaleLine,
  type StockItem,
} from './core'

/**
 * Receptury – zapis i odczyt z bazy (tylko serwer, service_role).
 * Zapisana sprzedaż dań zdejmuje składniki z magazynu (warehouse_moves, sale_ref = „danie:<id sprzedaży>”),
 * więc koszt sprzedaży w raporcie FIFO liczy się tak samo jak przy fakturach.
 */

const db = () => createServiceRoleClient()
type R<X> = X | { error: string }

const COLS = 'id, name, category, yield_qty, yield_unit, sale_price, vat_rate, target, ingredients, notes, active'
const row = (r: unknown): Recipe => {
  const x = r as Recipe
  return {
    ...x,
    yield_qty: Number(x.yield_qty),
    sale_price: x.sale_price == null ? null : Number(x.sale_price),
    target: Number(x.target),
  }
}
const r4 = (n: number) => Math.round(n * 10_000) / 10_000

async function recipes(companyId: string): Promise<Recipe[]> {
  const { data, error } = await allRows(db().from('recipes').select(COLS).eq('company_id', companyId).order('name'))
  if (error) throw new Error(error.message)
  return (data ?? []).map(row)
}
async function stock(companyId: string): Promise<{ on: boolean; items: StockItem[] }> {
  if (!(await getCompanyModules(companyId)).warehouse) return { on: false, items: [] }
  const items = await loadWarehouse(companyId)
  return {
    on: true,
    items: items.map(i => ({
      id: i.id,
      name: i.name,
      unit: i.unit,
      price: i.last_price ?? i.avg_price,
      stock: i.stock,
      hidden: i.hidden,
    })),
  }
}

export async function overview(companyId: string) {
  try {
    const [list, s] = await Promise.all([recipes(companyId), stock(companyId)])
    return { recipes: list, items: s.items, warehouse: s.on }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

const positive = (v: unknown, max = 1e6) => {
  const n = num(v)
  return n !== null && n > 0 && n <= max ? n : null
}
const price = (v: unknown) => {
  const n = num(v)
  return n !== null && n >= 0 && n < 1e7 ? n : null
}

function cleanIngredients(v: unknown): R<{ list: Ingredient[] }> {
  if (!Array.isArray(v) || v.length > 100) return { error: 'Receptura może mieć najwyżej 100 składników.' }
  const list: Ingredient[] = []
  for (const x of v as Record<string, unknown>[]) {
    const name = str(x?.name, 200)
    const qty = positive(x?.qty)
    if (!name) return { error: 'Wpisz nazwę każdego składnika.' }
    if (qty === null) return { error: `„${name}”: wpisz ilość większą od zera.` }
    if (!isUnit(x.unit)) return { error: `„${name}”: wybierz jednostkę.` }
    const waste = num(x.waste) ?? 0
    if (waste < 0 || waste > 95) return { error: `„${name}”: ubytek to od 0 do 95%.` }
    const recipe_id = isUuid(x.recipe_id) ? x.recipe_id : null
    const item_id = !recipe_id && isUuid(x.item_id) ? x.item_id : null
    const own = !recipe_id && !item_id
    list.push({
      item_id,
      recipe_id,
      name,
      qty: r4(qty),
      unit: x.unit,
      waste: round2(waste),
      price: own ? price(x.price) : null,
      price_unit: own && isUnit(x.price_unit) ? x.price_unit : null,
      pack_qty: item_id ? positive(x.pack_qty) : null,
      pack_unit: item_id && isUnit(x.pack_unit) ? x.pack_unit : null,
    })
  }
  return { list }
}

/** Czy receptura (po zapisie) zawiera samą siebie przez półprodukty. */
function loops(id: string, ingredients: Ingredient[], all: Map<string, Recipe>, seen = new Set<string>()): boolean {
  return ingredients.some(i => {
    if (!i.recipe_id) return false
    if (i.recipe_id === id) return true
    if (seen.has(i.recipe_id)) return false
    seen.add(i.recipe_id)
    return loops(id, all.get(i.recipe_id)?.ingredients ?? [], all, seen)
  })
}

export async function saveRecipe(
  companyId: string,
  b: Record<string, unknown>,
  userId: string,
  id?: string,
): Promise<R<Recipe>> {
  const name = str(b.name, 200)
  const yield_qty = positive(b.yield_qty)
  const target = num(b.target) ?? 30
  if (!name) return { error: 'Wpisz nazwę dania.' }
  if (yield_qty === null) return { error: 'Wpisz, ile porcji wychodzi z receptury.' }
  if (!(target > 0 && target <= 100)) return { error: 'Docelowy udział kosztu to od 1 do 100%.' }
  const ing = cleanIngredients(b.ingredients)
  if ('error' in ing) return ing
  try {
    const all = new Map((await recipes(companyId)).map(r => [r.id, r]))
    if (ing.list.some(i => i.recipe_id && !all.has(i.recipe_id)))
      return { error: 'Nie znaleziono wybranego półproduktu. Odśwież stronę.' }
    if (id && loops(id, ing.list, all)) return { error: 'Ta receptura zawierałaby samą siebie.' }
  } catch (e) {
    return { error: (e as Error).message }
  }
  const fields = {
    name,
    category: str(b.category, 80),
    yield_qty: r4(yield_qty),
    yield_unit: isUnit(b.yield_unit) ? b.yield_unit : 'porcja',
    sale_price: positive(b.sale_price),
    vat_rate: isLineVat(b.vat_rate) ? b.vat_rate : '20',
    target: round2(target),
    ingredients: ing.list,
    notes: str(b.notes, 8000),
    active: b.active !== false,
    updated_at: new Date().toISOString(),
  }
  const q = id
    ? db().from('recipes').update(fields).eq('company_id', companyId).eq('id', id)
    : db()
        .from('recipes')
        .insert({ ...fields, company_id: companyId, created_by: userId })
  const { data, error } = await q.select(COLS).single()
  return error ? { error: error.message } : row(data)
}

export async function deleteRecipe(companyId: string, id: string): Promise<R<{ ok: true }>> {
  try {
    const parent = (await recipes(companyId)).find(r => r.ingredients.some(i => i.recipe_id === id))
    if (parent) return { error: `Ta receptura jest składnikiem dania „${parent.name}”. Najpierw usuń ją stamtąd.` }
  } catch (e) {
    return { error: (e as Error).message }
  }
  const { error } = await db().from('recipes').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: error.message } : { ok: true }
}

/* ---------- sprzedaż dań i zużycie składników ---------- */

export async function listSales(companyId: string, from: string, to: string): Promise<R<{ sales: RecipeSale[] }>> {
  const { data, error } = await allRows(
    db()
      .from('recipe_sales')
      .select('id, sale_date, lines')
      .eq('company_id', companyId)
      .gte('sale_date', from)
      .lte('sale_date', to)
      .order('sale_date', { ascending: false })
      .order('created_at', { ascending: false }),
  )
  return error ? { error: error.message } : { sales: (data ?? []) as unknown as RecipeSale[] }
}

interface SavedSale {
  o_id: string
  o_date: string
  o_lines: SaleLine[]
  o_moves: number
  o_new: boolean
}
/** Czy zapisana wcześniej próba to ta sama sprzedaż (dzień, dania i porcje). */
function sameSale(saved: SavedSale, day: string, asked: { id: string; portions: number }[]): boolean {
  const key = (rows: [string, number][]) => JSON.stringify(rows.map(([id, n]) => `${id}:${n}`).sort())
  return (
    saved.o_date === day &&
    key(saved.o_lines.map(l => [l.recipe_id, l.portions])) === key(asked.map(a => [a.id, a.portions]))
  )
}

/**
 * Sprzedaż dnia: { sale_date, lines: [{ recipe_id, portions }], request_key } → wydanie składników z magazynu.
 * `other` – ta próba jest już zapisana, ale z innym dniem albo innymi porcjami; nic nowego nie powstało.
 */
export async function addSale(
  companyId: string,
  b: Record<string, unknown>,
  userId: string,
): Promise<R<RecipeSale & { moves: number; incomplete: string[]; other: boolean }>> {
  if (!isDate(b.sale_date)) return { error: 'Podaj dzień sprzedaży.' }
  const asked = (Array.isArray(b.lines) ? (b.lines as Record<string, unknown>[]) : [])
    .slice(0, 500)
    .map(l => ({ id: l?.recipe_id, portions: positive(l?.portions, 100_000) }))
    .filter((l): l is { id: string; portions: number } => isUuid(l.id) && l.portions !== null)
  if (!asked.length) return { error: 'Wpisz, ile porcji sprzedano.' }
  try {
    const [list, s] = await Promise.all([recipes(companyId), stock(companyId)])
    const bk = book(s.items, list)
    const lines: SaleLine[] = []
    const used = new Map<string, number>()
    // Dania ze składnikiem, którego nie da się policzyć: koszt jest zaniżony, a składnik nie schodzi z magazynu
    const incomplete = new Set<string>()
    for (const a of asked) {
      const r = bk.recipes.get(a.id)
      if (!r) return { error: 'Nie znaleziono receptury. Odśwież stronę.' }
      const cost = recipeCost(r, bk)
      if (cost.problems.length) incomplete.add(r.name)
      lines.push({
        recipe_id: r.id,
        name: r.name,
        portions: a.portions,
        price: r.sale_price ?? 0,
        vat_rate: r.vat_rate,
        cost: r4(cost.perUnit),
      })
      for (const [item, qty] of consumption(r, a.portions, bk)) used.set(item, (used.get(item) ?? 0) + qty)
    }
    const day = b.sale_date.split('-').reverse().join('.')
    const note = lines
      .map(l => `${l.name} × ${l.portions}`)
      .join(', ')
      .slice(0, 500)
    const moves = [...used]
      .map(([item_id, qty], i) => ({
        item_id,
        qty: r4(qty),
        line_no: i + 1,
        invoice_number: `Sprzedaż dań ${day}`,
        target: 'Sprzedaż dań',
        note,
      }))
      .filter(m => m.qty > 0)
    // Wpis i wydanie z magazynu w jednej transakcji; ponowienie tej samej próby zwraca pierwszy zapis
    const { data, error } = await db().rpc('misk_save_recipe_sale', {
      p_company: companyId,
      p_date: b.sale_date,
      p_lines: lines,
      p_moves: moves,
      p_user: userId,
      p_key: parseRequestKey(b.request_key),
    })
    if (error) return { error: error.message }
    const saved = (data as SavedSale[])[0]
    return {
      id: saved.o_id,
      sale_date: saved.o_date,
      lines: saved.o_lines,
      moves: saved.o_moves,
      incomplete: [...incomplete],
      other: !saved.o_new && !sameSale(saved, b.sale_date, asked),
    }
  } catch (e) {
    return { error: (e as Error).message }
  }
}

/** Cofnięcie zapisu sprzedaży: składniki wracają na stan. */
export async function deleteSale(companyId: string, id: string): Promise<R<{ ok: true }>> {
  if (!isUuid(id)) return { error: 'Nie znaleziono zapisu.' }
  const { error } = await db().rpc('misk_delete_recipe_sale', { p_company: companyId, p_id: id })
  return error ? { error: error.message } : { ok: true }
}
