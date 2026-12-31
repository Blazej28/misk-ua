import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { ChaosDb } from './helpers/chaos-supabase'

/** Panel klienta: suma sprzedaży miesiąca ze wszystkich faktur, także gdy jest ich więcej niż strona z bazy. */
const h = vi.hoisted(() => ({ db: null as unknown as ChaosDb }))
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => h.db }))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({
    access: { isSuperAdmin: false, role: 'company_owner', permissions: ['invoices', 'documents'] },
  }),
}))
vi.mock('@/lib/ksef/exchange-rates', () => ({ ensureKsefExchangeRatesQuietly: async () => undefined }))
vi.mock('@/lib/invoicing/sale-date-column', () => ({ ksefHasSaleDate: async () => true }))
vi.mock('@/lib/cash-register/server', () => ({ loadCashReports: async () => ({ reports: [] }) }))
vi.mock('@/lib/closing/income-year', () => ({
  loadIncomeYear: async () => ({
    figures: Array.from({ length: 12 }, () => ({ revenue: 0, costs: 0 })),
    purchases: [],
  }),
}))

import { GET } from '@/app/api/client/month-summary/route'

const id = (n: number) => String(n).padStart(6, '0')
beforeEach(() => {
  h.db = new ChaosDb()
  h.db.maxRows = 1000
})

describe('podsumowanie miesiąca', () => {
  it('2300 faktur z aplikacji i 1200 z KSeF: pełna suma, a na liście 100', async () => {
    const day = { company_id: 'c1', issue_date: '2026-11-10', sale_date: '2026-11-10', currency: 'PLN' }
    h.db.tables.sales_invoices = Array.from({ length: 2300 }, (_, i) => ({
      ...day,
      id: id(i),
      number: `FV/${i}`,
      status: 'issued',
      kind: 'VAT',
      net_total: 100,
      vat_total: 23,
      gross_total: 123,
    }))
    h.db.tables.ksef_imported_invoices = Array.from({ length: 1200 }, (_, i) => ({
      ...day,
      id: `k${id(i)}`,
      ksef_number: `K${i}`,
      subject_type: 'Subject1',
      review_status: 'accepted',
      net_amount: 10,
      vat_amount: 2.3,
      gross_amount: 12.3,
    }))
    const r = await GET(new NextRequest('https://pl.misk.work/api/x?company_id=c1&month=2026-11'))
    const { sales } = await r.json()
    expect(sales).toMatchObject({ issued: 3500, net: 242_000, vat: 55_660, gross: 297_660 })
    expect(sales.list).toHaveLength(100)
  })
})
