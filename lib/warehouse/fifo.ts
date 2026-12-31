/**
 * Wycena magazynu metodą FIFO („pierwsze przyszło – pierwsze wyszło”), bez bazy (do testów).
 *
 * Każde przyjęcie (dostawa z faktury zakupowej, nadwyżka z inwentaryzacji) to partia z ceną zakupu netto.
 * Wydanie (sprzedaż, wydanie na budowę, niedobór z inwentaryzacji) zdejmuje towar od najstarszej partii,
 * a jego koszt to suma (ilość z partii × cena partii). Gdy towaru brakuje na stanie (sprzedaż przed
 * zaksięgowaniem dostawy), brakującą ilość wyceniamy ostatnią znaną ceną i oznaczamy jako „brak na stanie”.
 */

import { round2 } from '@/lib/utils'

export interface FifoMove {
  id: string
  item_id: string
  kind: 'in' | 'out' | 'inventory'
  qty: number
  move_date: string
  created_at?: string | null
  unit_price: number | null
}

export interface FifoLot {
  moveId: string
  date: string
  qty: number
  unitPrice: number | null
}

export interface FifoIssue {
  moveId: string
  itemId: string
  date: string
  qty: number
  /** Koszt własny wydania (FIFO) */
  cost: number
  /** Ilość bez pokrycia w partiach (wyceniona ostatnią ceną albo bez ceny) */
  shortQty: number
  /** Ilość wyceniona bez ceny (partia bez ceny zakupu i brak wcześniejszej ceny) */
  unpricedQty: number
  /** Z których partii zeszło: id ruchu przyjęcia, ilość, cena */
  from: { moveId: string; qty: number; unitPrice: number | null }[]
}

export interface FifoItemResult {
  itemId: string
  lots: FifoLot[]
  stock: number
  value: number
  issues: FifoIssue[]
}

const r4 = (n: number) => Math.round(n * 10_000) / 10_000

/** Kolejność ruchów w dniu: najpierw przyjęcia, potem wydania (dostawa i sprzedaż tego samego dnia). */
const order = (m: FifoMove) => (m.kind === 'in' || (m.kind === 'inventory' && m.qty > 0) ? 0 : 1)

export function fifoForItem(itemId: string, moves: FifoMove[]): FifoItemResult {
  const list = moves
    .filter(m => m.item_id === itemId && Number.isFinite(m.qty) && m.qty !== 0)
    .sort(
      (a, b) =>
        a.move_date.localeCompare(b.move_date) ||
        order(a) - order(b) ||
        (a.created_at ?? '').localeCompare(b.created_at ?? '') ||
        a.id.localeCompare(b.id),
    )
  const lots: FifoLot[] = []
  const issues: FifoIssue[] = []
  let lastPrice: number | null = null
  for (const m of list) {
    const incoming = m.kind === 'in' ? Math.abs(m.qty) : m.kind === 'inventory' && m.qty > 0 ? m.qty : 0
    if (incoming > 0) {
      const price: number | null =
        m.unit_price != null && m.unit_price > 0 ? m.unit_price : m.kind === 'inventory' ? lastPrice : null
      lots.push({ moveId: m.id, date: m.move_date, qty: r4(incoming), unitPrice: price })
      if (price != null) lastPrice = price
      continue
    }
    let need = r4(Math.abs(m.qty))
    const issue: FifoIssue = {
      moveId: m.id,
      itemId,
      date: m.move_date,
      qty: need,
      cost: 0,
      shortQty: 0,
      unpricedQty: 0,
      from: [],
    }
    while (need > 0 && lots.length) {
      const lot = lots[0]
      const take = Math.min(lot.qty, need)
      issue.from.push({ moveId: lot.moveId, qty: r4(take), unitPrice: lot.unitPrice })
      if (lot.unitPrice != null) issue.cost += take * lot.unitPrice
      else issue.unpricedQty += take
      lot.qty = r4(lot.qty - take)
      need = r4(need - take)
      if (lot.qty <= 0) lots.shift()
    }
    if (need > 0) {
      issue.shortQty = need
      if (lastPrice != null) issue.cost += need * lastPrice
      else issue.unpricedQty += need
    }
    issue.cost = round2(issue.cost)
    issue.unpricedQty = r4(issue.unpricedQty)
    issues.push(issue)
  }
  const stock = r4(lots.reduce((s, l) => s + l.qty, 0))
  const value = round2(lots.reduce((s, l) => s + l.qty * (l.unitPrice ?? 0), 0))
  return { itemId, lots, stock, value, issues }
}

/** FIFO dla wszystkich pozycji naraz. */
export function fifoAll(moves: FifoMove[]): Map<string, FifoItemResult> {
  const byItem = new Map<string, FifoMove[]>()
  for (const m of moves) {
    if (!byItem.has(m.item_id)) byItem.set(m.item_id, [])
    byItem.get(m.item_id)!.push(m)
  }
  const out = new Map<string, FifoItemResult>()
  for (const [id, list] of byItem) out.set(id, fifoForItem(id, list))
  return out
}
