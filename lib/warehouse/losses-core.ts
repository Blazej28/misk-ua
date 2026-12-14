/**
 * Zwroty do dostawcy, towar uszkodzony i przeterminowany (Magazyn) – logika bez bazy (testy).
 * Strata / zwrot to wydanie z magazynu (ruch 'out') z powodem loss_reason; termin ważności to expiry_date
 * przy przyjęciu (partii). Ile partii zostało na stanie liczy FIFO (lib/warehouse/fifo.ts).
 */
import { fifoForItem, type FifoMove } from './fifo'

export const LOSS_REASONS = ['return_supplier', 'damaged', 'expired', 'other'] as const
export type LossReason = (typeof LOSS_REASONS)[number]

export const isLossReason = (v: unknown): v is LossReason =>
  typeof v === 'string' && (LOSS_REASONS as readonly string[]).includes(v)

export interface ExpiryMove extends FifoMove {
  expiry_date?: string | null
}

export interface ExpiringLot {
  moveId: string
  itemId: string
  expiry: string
  /** Ile z tej dostawy jest jeszcze na stanie (FIFO) */
  qty: number
  unitPrice: number | null
  daysLeft: number
}

const DAY = 86_400_000
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY)
}

/**
 * Partie z terminem ważności, które są jeszcze na stanie i kończą się w ciągu `days` dni (albo już minęły).
 * Sortowanie: najpierw najkrótszy termin.
 */
export function expiringLots(moves: ExpiryMove[], today: string, days: number): ExpiringLot[] {
  const expiry = new Map(moves.filter(m => m.kind === 'in' && m.expiry_date).map(m => [m.id, m.expiry_date!]))
  if (!expiry.size) return []
  const items = [...new Set(moves.filter(m => expiry.has(m.id)).map(m => m.item_id))]
  const out: ExpiringLot[] = []
  for (const itemId of items) {
    for (const lot of fifoForItem(itemId, moves).lots) {
      const exp = expiry.get(lot.moveId)
      if (!exp || !(lot.qty > 0)) continue
      const daysLeft = daysBetween(today, exp)
      if (daysLeft > days) continue
      out.push({ moveId: lot.moveId, itemId, expiry: exp, qty: lot.qty, unitPrice: lot.unitPrice, daysLeft })
    }
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft)
}
