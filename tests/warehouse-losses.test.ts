import { describe, expect, it } from 'vitest'
import { daysBetween, expiringLots, isLossReason, type ExpiryMove } from '@/lib/warehouse/losses-core'

const mv = (
  p: Partial<ExpiryMove> & { id: string; kind: ExpiryMove['kind']; qty: number; move_date: string },
): ExpiryMove => ({
  item_id: 'a',
  unit_price: 10,
  ...p,
})

describe('magazyn: zwroty, straty, terminy ważności', () => {
  it('powody strat', () => {
    expect(isLossReason('expired')).toBe(true)
    expect(isLossReason('return_supplier')).toBe(true)
    expect(isLossReason('xyz')).toBe(false)
    expect(isLossReason(null)).toBe(false)
  })

  it('dni do terminu', () => {
    expect(daysBetween('2026-12-14', '2026-12-24')).toBe(10)
    expect(daysBetween('2026-12-14', '2026-12-10')).toBe(-4)
  })

  it('partie na stanie z kończącym się terminem (FIFO zdejmuje najstarsze)', () => {
    const moves = [
      mv({ id: 'd1', kind: 'in', qty: 10, move_date: '2026-11-01', expiry_date: '2026-12-10' }),
      mv({ id: 'd2', kind: 'in', qty: 5, move_date: '2026-12-01', expiry_date: '2026-12-30' }),
      mv({ id: 'd3', kind: 'in', qty: 5, move_date: '2026-12-05', expiry_date: '2027-06-01' }),
      mv({ id: 'w1', kind: 'out', qty: 8, move_date: '2026-12-06' }),
    ]
    const lots = expiringLots(moves, '2026-12-14', 30)
    expect(lots.map(l => [l.moveId, l.qty, l.daysLeft])).toEqual([
      ['d1', 2, -4],
      ['d2', 5, 16],
    ])
  })

  it('zużyta partia nie wisi na liście', () => {
    const moves = [
      mv({ id: 'd1', kind: 'in', qty: 3, move_date: '2026-11-01', expiry_date: '2026-12-10' }),
      mv({ id: 'w1', kind: 'out', qty: 3, move_date: '2026-11-20' }),
    ]
    expect(expiringLots(moves, '2026-12-14', 30)).toEqual([])
  })
})
