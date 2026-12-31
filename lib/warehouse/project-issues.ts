import { createServiceRoleClient } from '@/lib/supabase/server'
import { hasWarehouse083 } from './store'

import { desiredIssues, isStockCategory, type InMove } from './project-issues-core'
import { allRows } from '@/lib/supabase/fetch-all'

const num = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

async function inChunks<T>(ids: string[], fn: (chunk: string[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 200) out.push(...(await fn(ids.slice(i, i + 200))))
  return out
}

/**
 * Uzgadnia automatyczne wydania z przypisaniami faktur do budów: dodaje brakujące,
 * zmienia budowę lub ilość, usuwa te, których faktura nie jest już przypisana.
 * Faktury historyczne i ręczne wydania zostają bez zmian. Bez skryptu 083 nic nie robi.
 */
export async function syncProjectIssues(
  companyId: string,
): Promise<{ created: number; updated: number; removed: number } | null> {
  if (!(await hasWarehouse083())) return null
  const supabase = createServiceRoleClient()
  const [insRes, autoRes] = await Promise.all([
    allRows(
      supabase
        .from('warehouse_moves')
        .select('item_id, ksef_invoice_id, line_no, qty, move_date, unit_price, invoice_number, seller_name')
        .eq('company_id', companyId)
        .eq('kind', 'in')
        .not('ksef_invoice_id', 'is', null),
    ),
    allRows(
      supabase
        .from('warehouse_moves')
        .select('id, ksef_invoice_id, line_no, qty, project_id, item_id')
        .eq('company_id', companyId)
        .eq('auto', true),
    ),
  ])
  if (insRes.error) throw new Error(insRes.error.message)
  if (autoRes.error) throw new Error(autoRes.error.message)
  const ins: InMove[] = (insRes.data ?? []).map(m => ({
    item_id: m.item_id as string,
    ksef_invoice_id: m.ksef_invoice_id as string,
    line_no: num(m.line_no),
    qty: num(m.qty),
    move_date: m.move_date as string,
    unit_price: m.unit_price == null ? null : num(m.unit_price),
    invoice_number: (m.invoice_number as string | null) ?? null,
    seller_name: (m.seller_name as string | null) ?? null,
  }))
  const invoiceIds = [...new Set(ins.map(m => m.ksef_invoice_id))]
  const invRows = await inChunks(invoiceIds, async chunk => {
    const { data, error } = await supabase
      .from('ksef_imported_invoices')
      .select('id, project_id, cost_split, category_id')
      .in('id', chunk)
    if (error) throw new Error(error.message)
    return data ?? []
  })
  const { data: cats } = await supabase.from('invoice_categories').select('id, name').eq('company_id', companyId)
  const stockCats = new Set((cats ?? []).filter(c => isStockCategory(c.name as string)).map(c => c.id as string))
  const invoices = new Map(
    invRows.map(r => [
      r.id as string,
      {
        project_id: (r.project_id as string | null) ?? null,
        cost_split: !!r.cost_split,
        to_stock: stockCats.has(r.category_id as string),
      },
    ]),
  )
  const splitIds = invRows.filter(r => r.cost_split).map(r => r.id as string)
  const allocRows = await inChunks(splitIds, async chunk => {
    const { data, error } = await allRows(
      supabase
        .from('invoice_line_allocations')
        .select('invoice_id, line_no, project_id, category_id')
        .in('invoice_id', chunk),
    )
    if (error) throw new Error(error.message)
    return data ?? []
  })
  const allocations = new Map(
    allocRows.map(a => [
      `${a.invoice_id}:${a.line_no}`,
      { project_id: (a.project_id as string | null) ?? null, to_stock: stockCats.has(a.category_id as string) },
    ]),
  )
  const desired = desiredIssues(ins, invoices, allocations)

  const projectIds = [...new Set(desired.map(d => d.project_id))]
  const projRows = await inChunks(projectIds, async chunk => {
    const { data, error } = await supabase.from('projects').select('id, name').in('id', chunk)
    if (error) throw new Error(error.message)
    return data ?? []
  })
  const projectName = new Map(projRows.map(p => [p.id as string, (p.name as string) ?? '']))

  const existing = new Map((autoRes.data ?? []).map(m => [`${m.ksef_invoice_id}:${m.line_no}`, m]))
  const toInsert: Record<string, unknown>[] = []
  let updated = 0
  for (const d of desired) {
    const key = `${d.ksef_invoice_id}:${d.line_no}`
    const ex = existing.get(key)
    existing.delete(key)
    const target = (projectName.get(d.project_id) || 'Budowa').slice(0, 200)
    if (!ex) {
      toInsert.push({
        company_id: companyId,
        item_id: d.item_id,
        kind: 'out',
        auto: true,
        qty: d.qty,
        move_date: d.move_date,
        unit_price: d.unit_price,
        ksef_invoice_id: d.ksef_invoice_id,
        line_no: d.line_no,
        invoice_number: d.invoice_number,
        seller_name: d.seller_name,
        project_id: d.project_id,
        target,
        note: 'Z przypisania faktury do budowy',
      })
    } else if (ex.project_id !== d.project_id || num(ex.qty) !== d.qty || ex.item_id !== d.item_id) {
      const { error } = await supabase
        .from('warehouse_moves')
        .update({ project_id: d.project_id, qty: d.qty, item_id: d.item_id, target })
        .eq('id', ex.id as string)
      if (error) throw new Error(error.message)
      updated++
    }
  }
  for (let i = 0; i < toInsert.length; i += 500) {
    const { error } = await supabase.from('warehouse_moves').insert(toInsert.slice(i, i + 500))
    if (error) throw new Error(error.message)
  }
  const stale = [...existing.values()].map(m => m.id as string)
  for (let i = 0; i < stale.length; i += 200) {
    const { error } = await supabase
      .from('warehouse_moves')
      .delete()
      .in('id', stale.slice(i, i + 200))
      .eq('auto', true)
    if (error) throw new Error(error.message)
  }
  return { created: toInsert.length, updated, removed: stale.length }
}
