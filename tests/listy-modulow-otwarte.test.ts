import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { listComplaints } from '@/lib/complaints/server'
import { listAll } from '@/lib/equipment-rental/server'
import { listOrders } from '@/lib/service-orders/server'

const base = (id: string, status: string, day: string, company_id = 'F') => ({
  id,
  company_id,
  status,
  received_on: day,
  date_from: day,
  created_at: `${day}T08:00:00Z`,
  number: id,
  price_mode: 'gross',
  lines: [],
})

beforeEach(() => {
  db = new ChaosDb()
  db.maxRows = 1000
})

describe('listy modułów: najpierw otwarte', () => {
  it('zlecenia: otwarte z kwotą i najnowsze, bez starej historii', async () => {
    db.tables.service_orders = [
      ...Array.from({ length: 1500 }, (_, i) => base(`stare-${i}`, 'released', '2025-01-10')),
      ...Array.from({ length: 1200 }, (_, i) => base(`otwarte-${i}`, 'in_progress', '2026-02-10')),
      base('najnowsze', 'released', '2026-12-20'),
      base('obce', 'in_progress', '2026-12-21', 'INNA'),
    ]
    db.tables.service_order_lines = [
      { id: 'l1', company_id: 'F', order_id: 'otwarte-7', kind: 'part', qty: 2, unit_price: 50, vat_rate: '23' },
      { id: 'l2', company_id: 'F', order_id: 'stare-1', kind: 'part', qty: 1, unit_price: 10, vat_rate: '23' },
    ]
    const open = await listOrders('F', true)
    if ('error' in open) throw new Error(open.error)
    expect(open.orders).toHaveLength(1201)
    expect(open.orders[0].id).toBe('najnowsze')
    expect(open.orders.find(o => o.id === 'otwarte-7')?.gross).toBe(100)
    const all = await listOrders('F')
    if ('error' in all) throw new Error(all.error)
    expect(all.orders).toHaveLength(2701)
  })

  it('najnowsza otwarta nie pojawia się dwa razy, a pusta firma daje pustą listę', async () => {
    db.tables.complaints = [base('a', 'new', '2026-12-20'), base('b', 'closed', '2026-12-01')]
    const r = await listComplaints('F', true)
    expect('complaints' in r && r.complaints.map(c => c.id)).toEqual(['a'])
    const none = await listComplaints('NOWA', true)
    expect('complaints' in none && none.complaints).toEqual([])
  })

  it('wypożyczalnia: zostają rezerwacje i wydane, bo z nich liczą się wolne sztuki', async () => {
    db.tables.equipment_rentals = [
      base('zwrot', 'returned', '2025-05-01'),
      base('wydane', 'out', '2026-01-01'),
      base('rezerwacja', 'reserved', '2027-01-05'),
    ]
    db.tables.rental_equipment = []
    const r = await listAll('F', true)
    expect('rentals' in r && r.rentals.map(x => x.id)).toEqual(['rezerwacja', 'wydane'])
  })

  it('błąd jednego z odczytów nie udaje pustej listy', async () => {
    db.tables.complaints = [base('a', 'new', '2026-12-20')]
    let n = 0
    db.failWhen(o => o.table === 'complaints' && ++n === 2)
    expect(await listComplaints('F', true)).toHaveProperty('error')
  })
})
