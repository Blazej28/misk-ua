import { APP_TIME_ZONE } from '@/lib/country'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { expiringLots, type ExpiringLot, type ExpiryMove, type LossReason } from './losses-core'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Zwroty i straty w Magazynie oraz terminy ważności (kolumny warehouse_moves.loss_reason / expiry_date,
 * migracja „magazyn-zwroty-straty”). Gdy kolumn nie ma, funkcje zwracają puste listy z flagą missing.
 */

const num = (v: unknown) => Number(v ?? 0) || 0
export const LOSSES_HINT = 'Zwroty, straty i terminy ważności włączą się po migracji bazy „magazyn-zwroty-straty”.'
const missingCol = (m: string | undefined) => !!m && /loss_reason|expiry_date/.test(m)

export interface LossRow {
  id: string
  item_id: string
  item_name: string
  unit: string
  qty: number
  move_date: string
  reason: LossReason
  target: string | null
  note: string | null
  /** Wartość wg średniej ceny zakupu pozycji (szacunek) */
  value: number | null
}

export async function loadLosses(
  companyId: string,
  from: string,
  to: string,
): Promise<{ rows: LossRow[]; missing?: boolean }> {
  const db = createServiceRoleClient()
  const { data, error } = await allRows(
    db
      .from('warehouse_moves')
      .select('id, item_id, qty, move_date, loss_reason, target, note')
      .eq('company_id', companyId)
      .eq('kind', 'out')
      .not('loss_reason', 'is', null)
      .gte('move_date', from)
      .lte('move_date', to)
      .order('move_date', { ascending: false }),
  )
  if (error) {
    if (missingCol(error.message)) return { rows: [], missing: true }
    throw new Error(error.message)
  }
  const ids = [...new Set((data ?? []).map(m => m.item_id as string))]
  const items = new Map<string, { name: string; unit: string; price: number | null }>()
  if (ids.length) {
    const { data: its } = await db.from('warehouse_items').select('id, name, unit, last_price').in('id', ids)
    for (const i of its ?? [])
      items.set(i.id as string, {
        name: i.name as string,
        unit: (i.unit as string) ?? '',
        price: i.last_price == null ? null : num(i.last_price),
      })
  }
  return {
    rows: (data ?? []).map(m => {
      const it = items.get(m.item_id as string)
      const qty = Math.abs(num(m.qty))
      return {
        id: m.id as string,
        item_id: m.item_id as string,
        item_name: it?.name ?? '?',
        unit: it?.unit ?? '',
        qty,
        move_date: m.move_date as string,
        reason: m.loss_reason as LossReason,
        target: (m.target as string | null) ?? null,
        note: (m.note as string | null) ?? null,
        value: it?.price == null ? null : Math.round(qty * it.price * 100) / 100,
      }
    }),
  }
}

export interface ExpiringRow extends ExpiringLot {
  item_name: string
  unit: string
}

/** Partie na stanie z terminem ważności w ciągu `days` dni albo po terminie. */
export async function loadExpiring(companyId: string, days = 30): Promise<{ rows: ExpiringRow[]; missing?: boolean }> {
  const db = createServiceRoleClient()
  const { data: withExp, error } = await allRows(
    db
      .from('warehouse_moves')
      .select('item_id')
      .eq('company_id', companyId)
      .eq('kind', 'in')
      .not('expiry_date', 'is', null),
  )
  if (error) {
    if (missingCol(error.message)) return { rows: [], missing: true }
    throw new Error(error.message)
  }
  const itemIds = [...new Set((withExp ?? []).map(m => m.item_id as string))]
  if (!itemIds.length) return { rows: [] }
  const moves: ExpiryMove[] = []
  for (let i = 0; i < itemIds.length; i += 100) {
    const { data, error: e2 } = await allRows(
      db
        .from('warehouse_moves')
        .select('id, item_id, kind, qty, move_date, created_at, unit_price, expiry_date')
        .eq('company_id', companyId)
        .in('item_id', itemIds.slice(i, i + 100)),
    )
    if (e2) throw new Error(e2.message)
    for (const m of data ?? [])
      moves.push({
        ...(m as unknown as ExpiryMove),
        qty: num(m.qty),
        unit_price: m.unit_price == null ? null : num(m.unit_price),
      })
  }
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
  const lots = expiringLots(moves, today, days)
  const { data: its } = await db.from('warehouse_items').select('id, name, unit').in('id', itemIds)
  const names = new Map(
    (its ?? []).map(i => [i.id as string, { name: i.name as string, unit: (i.unit as string) ?? '' }]),
  )
  return {
    rows: lots.map(l => ({ ...l, item_name: names.get(l.itemId)?.name ?? '?', unit: names.get(l.itemId)?.unit ?? '' })),
  }
}

/** Termin ważności dostawy (tylko przyjęcie 'in'); null usuwa. */
export async function setMoveExpiry(companyId: string, moveId: string, date: string | null): Promise<void> {
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Zły format daty')
  const { data, error } = await createServiceRoleClient()
    .from('warehouse_moves')
    .update({ expiry_date: date })
    .eq('id', moveId)
    .eq('company_id', companyId)
    .eq('kind', 'in')
    .select('id')
  if (error) throw new Error(missingCol(error.message) ? LOSSES_HINT : error.message)
  if (!data?.length) throw new Error('Termin ważności ustawia się przy przyjęciu (dostawie)')
}
