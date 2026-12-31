/**
 * Audyt architektury 20.12.2026 A-03: jedno zamówienie ze sklepu = jedna faktura, także przy dwóch równoległych
 * wywołaniach i po awarii w połowie. Atrapa bazy (bez sieci).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/invoicing/invoice-service', () => ({
  buildInvoice: (input: Record<string, unknown>) => ({ row: { company_id: input.company_id }, items: [] }),
  saveItems: vi.fn(async () => null),
  issueInvoice: vi.fn(async (id: string) => {
    const row = db.rows('sales_invoices').find(r => r.id === id)!
    Object.assign(row, { status: 'issued', number: `FV/${id}` })
    return { number: row.number }
  }),
}))

import { invoicesForOrders } from '@/lib/ecommerce/server'

const invoices = () => db.rows('sales_invoices').filter(r => r.shop_order_id === 'O1')

beforeEach(() => {
  db = new ChaosDb()
  db.unique('sales_invoices', ['shop_order_id'], r => r.status !== 'cancelled')
  db.rows('shop_orders').push({
    id: 'O1',
    company_id: 'F',
    external_id: 'A-1',
    invoice_id: null,
    order_date: '2026-12-18',
    total: 123,
    delivery_cost: 0,
    currency: 'PLN',
    lines: [{ name: 'Kubek', qty: 1, unitGross: 123 }],
  })
})

describe('faktury z zamówień sklepu bez dubli', () => {
  it('dwa wywołania naraz → jedna faktura', async () => {
    await Promise.all([invoicesForOrders('F', 'U', ['O1'], true), invoicesForOrders('F', 'U', ['O1'], true)])
    expect(invoices()).toHaveLength(1)
    expect(db.rows('shop_orders')[0].invoice_id).toBe(invoices()[0].id)
  })

  it('awaria po utworzeniu faktury, przed podpięciem → kolejne wywołanie podpina tę samą fakturę', async () => {
    db.rows('sales_invoices').push({ id: 'OLD', company_id: 'F', status: 'draft', shop_order_id: 'O1' })
    db.rows('shop_orders')[0].invoice_claimed_at = new Date(Date.now() - 20 * 60_000).toISOString()
    const r = await invoicesForOrders('F', 'U', ['O1'], true)
    expect(invoices()).toHaveLength(1)
    expect(db.rows('shop_orders')[0]).toMatchObject({ invoice_id: 'OLD', invoice_number: 'FV/OLD' })
    expect(r.created).toBe(0)
  })

  it('świeże zajęcie przez inne wywołanie → zamówienie pominięte', async () => {
    db.rows('shop_orders')[0].invoice_claimed_at = new Date().toISOString()
    await invoicesForOrders('F', 'U', ['O1'], true)
    expect(invoices()).toHaveLength(0)
  })
})
