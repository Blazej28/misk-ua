import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb, gate } from './helpers/chaos-supabase'

// dwie wpłaty do tej samej faktury w tej samej chwili (np. przelew z wyciągu
// i PayU, albo dwie osoby). recalcPayments czyta wpłaty i zapisuje sumę – wolniejsze żądanie nadpisuje nowszą sumę
// starszą. Faktura zapłacona w całości zostaje „częściowo zapłacona” (przypomnienia o zapłacie idą do klienta).

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { recalcPayments } from '@/lib/invoicing/payments'

beforeEach(() => {
  db = new ChaosDb()
  db.rows('sales_invoices').push({
    id: 'INV',
    company_id: 'F',
    number: 'FV 1/12/2026',
    status: 'issued',
    kind: 'VAT',
    gross_total: 200,
    paid_amount: 0,
    payment_status: 'unpaid',
  })
})

const pay = (amount: number) =>
  db.rows('sales_invoice_payments').push({
    id: `P${amount}-${db.rows('sales_invoice_payments').length}`,
    company_id: 'F',
    invoice_id: 'INV',
    amount,
    payment_date: '2026-12-10',
    kind: 'payment',
    method: 'transfer',
    source: 'bank_file',
  })

describe('recalcPayments przy równoczesnych wpłatach', () => {
  it('wolniejsze przeliczenie nie nadpisuje nowszej sumy starszą', async () => {
    const hold = gate()
    let first = true
    db.before(async o => {
      if (o.table === 'sales_invoices' && o.op === 'update' && first) {
        first = false
        await hold.wait()
      }
    })
    pay(100)
    const a = recalcPayments({ source: 'app', id: 'INV' }) // przeliczenie po 1. wpłacie – utknęło przed zapisem
    await new Promise(r => setTimeout(r, 10))
    pay(100)
    await recalcPayments({ source: 'app', id: 'INV' }) // przeliczenie po 2. wpłacie – zapisuje 200
    hold.open()
    await a
    const inv = db.rows('sales_invoices')[0]
    expect(inv.paid_amount).toBe(200)
    expect(inv.payment_status).toBe('paid')
  })
})
