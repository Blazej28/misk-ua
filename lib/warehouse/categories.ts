import { createServiceRoleClient } from '@/lib/supabase/server'
import { WAREHOUSE_CATEGORIES } from './classify'
import { FOOD_WAREHOUSE_CATEGORIES, isFoodBusiness } from './classify-food'
import { IT_WAREHOUSE_CATEGORIES, isItBusiness } from './classify-it'
import { mergeCategoryLists, cleanCategoryName } from './categories-core'
import { allRows } from '@/lib/supabase/fetch-all'

export { cleanCategoryName }

export const WAREHOUSE_CATEGORIES_HINT = 'Uruchom w Supabase skrypt scripts/096-kategorie-magazynu.sql'
const missing = (m: string) => /warehouse_categories/.test(m) && /does not exist|schema cache|Could not find/i.test(m)

type CompanyPkd = { pkd_main?: string | null; pkd_codes?: unknown } | null

/** Domyślne kategorie magazynu wg branży firmy (PKD). */
export function defaultWarehouseCategories(company: CompanyPkd): string[] {
  if (isFoodBusiness(company)) return [...FOOD_WAREHOUSE_CATEGORIES]
  if (isItBusiness(company)) return [...IT_WAREHOUSE_CATEGORIES]
  return [...WAREHOUSE_CATEGORIES]
}

export interface WarehouseCategoryList {
  /** Kategorie w ustalonej kolejności (własne firmy albo domyślne wg branży) + użyte w pozycjach spoza listy */
  categories: string[]
  /** Firma ma własną listę (ustawioną przez administratora) */
  custom: boolean
  /** Liczba pozycji magazynu w każdej kategorii */
  counts: Record<string, number>
}

async function savedList(companyId: string): Promise<string[] | null> {
  const { data, error } = await createServiceRoleClient()
    .from('warehouse_categories')
    .select('name, sort')
    .eq('company_id', companyId)
    .order('sort')
    .order('name')
  if (error) {
    if (missing(error.message)) return null
    throw new Error(error.message)
  }
  return (data ?? []).map(r => r.name as string)
}

async function usedCategories(companyId: string): Promise<Record<string, number>> {
  const { data, error } = await allRows(
    createServiceRoleClient().from('warehouse_items').select('category').eq('company_id', companyId),
  )
  const counts: Record<string, number> = {}
  for (const r of error ? [] : (data ?? [])) {
    const c = (r.category as string | null) ?? 'Inne'
    counts[c] = (counts[c] ?? 0) + 1
  }
  return counts
}

export async function loadWarehouseCategories(companyId: string): Promise<WarehouseCategoryList> {
  const supabase = createServiceRoleClient()
  const [saved, used, comp] = await Promise.all([
    savedList(companyId),
    usedCategories(companyId),
    supabase.from('companies').select('pkd_main, pkd_codes').eq('id', companyId).maybeSingle(),
  ])
  const custom = !!saved?.length
  const base = custom ? saved! : defaultWarehouseCategories(comp.data ?? null)
  return { categories: mergeCategoryLists(base, Object.keys(used)), custom, counts: used }
}

/** Przed pierwszą zmianą zapisuje bieżącą (domyślną) listę jako własną listę firmy. */
async function ensureSaved(companyId: string, userId: string): Promise<string[]> {
  const saved = await savedList(companyId)
  if (saved === null) throw new Error(WAREHOUSE_CATEGORIES_HINT)
  if (saved.length) return saved
  const { categories } = await loadWarehouseCategories(companyId)
  await writeOrder(companyId, userId, categories)
  return categories
}

async function writeOrder(companyId: string, userId: string, names: string[]) {
  const supabase = createServiceRoleClient()
  const rows = names.map((name, i) => ({ company_id: companyId, name, sort: i + 1, created_by: userId }))
  if (!rows.length) return
  const { error } = await supabase.from('warehouse_categories').upsert(rows, { onConflict: 'company_id,name' })
  if (error) throw new Error(error.message)
}

const same = (a: string, b: string) => a.toLocaleLowerCase('pl') === b.toLocaleLowerCase('pl')

export async function addWarehouseCategory(companyId: string, userId: string, rawName: unknown): Promise<void> {
  const name = cleanCategoryName(rawName)
  if (!name) throw new Error('Podaj nazwę kategorii')
  const list = await ensureSaved(companyId, userId)
  if (list.some(c => same(c, name))) throw new Error('Podaj inną nazwę: taka kategoria już jest')
  if (list.length >= 60) throw new Error('Nie znaleziono miejsca: firma może mieć najwyżej 60 kategorii')
  await writeOrder(companyId, userId, [...list, name])
}

/** Zmiana nazwy kategorii razem z pozycjami magazynu, które ją mają. */
export async function renameWarehouseCategory(
  companyId: string,
  userId: string,
  from: unknown,
  to: unknown,
): Promise<void> {
  const oldName = typeof from === 'string' ? from : ''
  const newName = cleanCategoryName(to)
  if (!oldName || !newName) throw new Error('Podaj nową nazwę kategorii')
  if (oldName === newName) return
  const list = await ensureSaved(companyId, userId)
  if (list.some(c => same(c, newName) && c !== oldName)) throw new Error('Podaj inną nazwę: taka kategoria już jest')
  const supabase = createServiceRoleClient()
  const at = list.indexOf(oldName)
  const next = at >= 0 ? list.map(c => (c === oldName ? newName : c)) : [...list, newName]
  const { error: de } = await supabase
    .from('warehouse_categories')
    .delete()
    .eq('company_id', companyId)
    .eq('name', oldName)
  if (de) throw new Error(de.message)
  await writeOrder(companyId, userId, next)
  const q = supabase
    .from('warehouse_items')
    .update({ category: newName, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
  const { error } = await (oldName === 'Inne' ? q.or('category.eq.Inne,category.is.null') : q.eq('category', oldName))
  if (error) throw new Error(error.message)
}

/** Usunięcie kategorii z listy: jej pozycje przechodzą do wskazanej kategorii (albo bez kategorii = „Inne”). */
export async function deleteWarehouseCategory(
  companyId: string,
  userId: string,
  name: unknown,
  moveTo: unknown,
): Promise<number> {
  const cat = typeof name === 'string' ? name : ''
  if (!cat) throw new Error('Podaj kategorię')
  const target = typeof moveTo === 'string' && moveTo.trim() ? cleanCategoryName(moveTo) : null
  if (target === cat) throw new Error('Podaj inną kategorię docelową')
  const list = await ensureSaved(companyId, userId)
  const supabase = createServiceRoleClient()
  const { data: moved, error } = await supabase
    .from('warehouse_items')
    .update({ category: target, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('category', cat)
    .select('id')
  if (error) throw new Error(error.message)
  const { error: de } = await supabase.from('warehouse_categories').delete().eq('company_id', companyId).eq('name', cat)
  if (de) throw new Error(de.message)
  if (target && !list.includes(target)) await writeOrder(companyId, userId, [...list.filter(c => c !== cat), target])
  return moved?.length ?? 0
}

/** Nowa kolejność kategorii (nazwy spoza listy są dopisywane). */
export async function reorderWarehouseCategories(companyId: string, userId: string, names: unknown): Promise<void> {
  if (!Array.isArray(names)) throw new Error('Podaj kolejność kategorii')
  const list = await ensureSaved(companyId, userId)
  const order = names.filter((n): n is string => typeof n === 'string' && list.includes(n))
  await writeOrder(companyId, userId, mergeCategoryLists(order, list))
}

/** Przeniesienie wielu pozycji do kategorii (kategoria spoza listy zostaje do niej dopisana). */
export async function setItemsCategory(
  companyId: string,
  userId: string,
  itemIds: unknown,
  category: unknown,
): Promise<number> {
  const ids = Array.isArray(itemIds) ? itemIds.filter((x): x is string => typeof x === 'string').slice(0, 5000) : []
  if (!ids.length) throw new Error('Podaj pozycje do przeniesienia')
  const cat = cleanCategoryName(category) || null
  const supabase = createServiceRoleClient()
  let n = 0
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase
      .from('warehouse_items')
      .update({ category: cat, updated_at: new Date().toISOString() })
      .eq('company_id', companyId)
      .in('id', ids.slice(i, i + 200))
      .select('id')
    if (error) throw new Error(error.message)
    n += data?.length ?? 0
  }
  if (cat) {
    const saved = await savedList(companyId)
    if (saved?.length && !saved.includes(cat)) await writeOrder(companyId, userId, [...saved, cat])
  }
  return n
}
