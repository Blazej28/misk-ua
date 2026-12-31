import { beforeEach, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Zadanie co godzinę: starsza niedostarczona faktura nie może zniknąć za nowszymi. Dane syntetyczne.
let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/company-verify/server', () => ({ companyUnverified: async () => false }))

import { deliverRecentInvoices } from '@/lib/invoicing/misk-delivery'

const BUYER = '5252248481'
beforeEach(() => {
  db = new ChaosDb()
  db.maxRows = 1000
  db.tables.companies = [
    { id: 'A', name: 'Sprzedawca', nip: '5260250274', is_demo: false, deleted_at: null },
    { id: 'B', name: 'Nabywca', nip: BUYER, is_demo: false, deleted_at: null },
  ]
})
const invoice = (i: number, buyer_nip = BUYER) => ({
  id: `f${String(i).padStart(5, '0')}`,
  company_id: 'A',
  kind: 'VAT',
  status: 'issued',
  number: `FV/${i}`,
  buyer_id_type: 'NIP',
  buyer_nip,
  updated_at: new Date(Date.now() - 86_400_000 + i * 1000).toISOString(),
})

it('najstarsza z 1501 faktur jest sprawdzana, choć 1500 nowszych już dostarczono', async () => {
  db.tables.sales_invoices = Array.from({ length: 1501 }, (_, i) => invoice(i))
  db.tables.misk_invoice_deliveries = Array.from({ length: 1500 }, (_, i) => ({
    id: `d${i}`,
    sales_invoice_id: invoice(i + 1).id,
    buyer_company_id: 'B',
    status: 'delivered',
  }))
  expect((await deliverRecentInvoices(Date.now() + 15_000)).checked).toBe(1)
})

it('faktury dla nabywców spoza MiSK nie zajmują czasu zadania', async () => {
  db.tables.sales_invoices = [invoice(1, '7712928529'), invoice(2)]
  expect((await deliverRecentInvoices(Date.now() + 15_000)).checked).toBe(1)
})
