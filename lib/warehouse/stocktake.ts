import { createServiceRoleClient } from '@/lib/supabase/server'
import { loadWarehouse } from './store'

export type { Stocktake, StocktakeLine } from './stocktake-core'
export { stocktakeTotals } from './stocktake-core'
import type { Stocktake, StocktakeLine } from './stocktake-core'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

const r4 = (x: number) => Math.round(x * 10000) / 10000
const num = (v: unknown) => {
  const x = Number(
    String(v ?? '')
      .replace(/\s/g, '')
      .replace(',', '.'),
  )
  return Number.isFinite(x) ? x : 0
}
const nullableNum = (v: unknown) => (v == null || v === '' ? null : num(v))

export async function listStocktakes(companyId: string): Promise<Stocktake[]> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('warehouse_stocktakes')
    .select('*')
    .eq('company_id', companyId)
    .order('stocktake_date', { ascending: false })
    .limit(100)
  if (error) throw new Error(error.message)
  const ids = (data ?? []).map(s => s.id as string)
  const counts = new Map<string, { lines: number; counted: number }>()
  if (ids.length) {
    const { data: ls, error: le } = await allRows(
      supabase.from('warehouse_stocktake_lines').select('stocktake_id, counted').in('stocktake_id', ids),
    )
    if (le) throw new Error(le.message)
    for (const l of ls ?? []) {
      const c = counts.get(l.stocktake_id as string) ?? { lines: 0, counted: 0 }
      c.lines++
      if (l.counted != null) c.counted++
      counts.set(l.stocktake_id as string, c)
    }
  }
  return (data ?? []).map(s => ({ ...(s as Stocktake), ...(counts.get(s.id as string) ?? { lines: 0, counted: 0 }) }))
}

/** Nowy remanent na dzień: arkusz ze wszystkimi widocznymi pozycjami i stanem z programu na ten dzień. */
export async function createStocktake(
  companyId: string,
  userId: string,
  input: { date?: string | null; title?: string | null },
): Promise<string> {
  const supabase = createServiceRoleClient()
  const { data: open } = await supabase
    .from('warehouse_stocktakes')
    .select('id')
    .eq('company_id', companyId)
    .eq('status', 'open')
    .limit(1)
  if (open?.length) throw new Error('Podaj wynik otwartego remanentu albo go usuń, zanim zaczniesz nowy')
  const date = input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : todayInCountry()
  const items = await loadWarehouse(companyId, date)
  if (!items.length) throw new Error('Nie znaleziono pozycji magazynu do spisania')
  const { data: st, error } = await supabase
    .from('warehouse_stocktakes')
    .insert({
      company_id: companyId,
      stocktake_date: date,
      title: input.title?.trim().slice(0, 200) || `Remanent ${date.slice(0, 4)}`,
      created_by: userId,
    })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  const rows = items.map(i => ({
    stocktake_id: st.id,
    item_id: i.id,
    name: i.name,
    unit: i.unit,
    category: i.category,
    expected: i.stock,
    unit_price: i.avg_price ?? i.last_price,
  }))
  for (let k = 0; k < rows.length; k += 500) {
    const { error: le } = await supabase.from('warehouse_stocktake_lines').insert(rows.slice(k, k + 500))
    if (le) throw new Error(le.message)
  }
  return st.id as string
}

async function ownStocktake(companyId: string, id: string) {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('warehouse_stocktakes')
    .select('*')
    .eq('id', id)
    .eq('company_id', companyId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new Error('Nie znaleziono remanentu')
  return data as Stocktake
}

export async function loadStocktake(
  companyId: string,
  id: string,
): Promise<{ stocktake: Stocktake; lines: StocktakeLine[] }> {
  const stocktake = await ownStocktake(companyId, id)
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('warehouse_stocktake_lines')
      .select('*')
      .eq('stocktake_id', id)
      .order('category')
      .order('name'),
  )
  if (error) throw new Error(error.message)
  const lines = (data ?? []).map(l => ({
    id: l.id as string,
    item_id: l.item_id as string,
    name: l.name as string,
    unit: l.unit as string,
    category: (l.category as string | null) ?? null,
    expected: num(l.expected),
    counted: nullableNum(l.counted),
    unit_price: nullableNum(l.unit_price),
  }))
  return { stocktake, lines }
}

/** Zapis policzonych ilości (null czyści). */
export async function saveCounts(
  companyId: string,
  id: string,
  counts: { line_id: string; counted: unknown }[],
): Promise<number> {
  const st = await ownStocktake(companyId, id)
  if (st.status !== 'open') throw new Error('Nie znaleziono otwartego remanentu: ten jest już zamknięty')
  const supabase = createServiceRoleClient()
  let n = 0
  for (const c of counts) {
    const v = nullableNum(c.counted)
    if (v != null && v < 0) throw new Error('Podaj ilość 0 lub więcej')
    const { error } = await supabase
      .from('warehouse_stocktake_lines')
      .update({ counted: v == null ? null : r4(v) })
      .eq('id', c.line_id)
      .eq('stocktake_id', id)
    if (error) throw new Error(error.message)
    n++
  }
  return n
}

/**
 * Zamknięcie remanentu: dla każdej spisanej pozycji z różnicą dodaje korektę stanu na dzień remanentu
 * (policzono − stan z programu). Pozycje niespisane zostają bez zmian, chyba że uncountedAsZero.
 */
export async function closeStocktake(
  companyId: string,
  userId: string,
  id: string,
  uncountedAsZero = false,
): Promise<{ corrections: number }> {
  const { stocktake, lines } = await loadStocktake(companyId, id)
  if (stocktake.status !== 'open') throw new Error('Nie znaleziono otwartego remanentu: ten jest już zamknięty')
  const supabase = createServiceRoleClient()
  const moves: Record<string, unknown>[] = []
  for (const l of lines) {
    const counted = l.counted ?? (uncountedAsZero ? 0 : null)
    if (counted == null) continue
    const delta = r4(counted - l.expected)
    if (delta === 0) continue
    moves.push({
      company_id: companyId,
      item_id: l.item_id,
      kind: 'inventory',
      qty: delta,
      move_date: stocktake.stocktake_date,
      unit_price: l.unit_price,
      stocktake_id: id,
      note: `${stocktake.title ?? 'Remanent'}: policzono ${counted} ${l.unit}, w programie ${l.expected}`.slice(0, 500),
      created_by: userId,
    })
  }
  for (let k = 0; k < moves.length; k += 500) {
    const { error } = await supabase.from('warehouse_moves').insert(moves.slice(k, k + 500))
    if (error) throw new Error(error.message)
  }
  if (uncountedAsZero) {
    const { error } = await supabase
      .from('warehouse_stocktake_lines')
      .update({ counted: 0 })
      .eq('stocktake_id', id)
      .is('counted', null)
    if (error) throw new Error(error.message)
  }
  const { error } = await supabase
    .from('warehouse_stocktakes')
    .update({ status: 'closed', closed_at: new Date().toISOString() })
    .eq('id', id)
  if (error) throw new Error(error.message)
  return { corrections: moves.length }
}

/** Usunięcie otwartego remanentu (zamkniętego nie usuwamy: jego korekty są już w stanach). */
export async function deleteStocktake(companyId: string, id: string): Promise<void> {
  const st = await ownStocktake(companyId, id)
  if (st.status !== 'open') throw new Error('Nie znaleziono otwartego remanentu: zamkniętego nie można usunąć')
  const { error } = await createServiceRoleClient().from('warehouse_stocktakes').delete().eq('id', id)
  if (error) throw new Error(error.message)
}
