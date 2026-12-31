import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Pozostałości audytu architektury 20.12.2026: „Dekretuj” ponad 1000 dowodów (AR1-N04) i ewidencja NGO przy awarii banku (AR2-N07)

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => db }))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({
    access: { user: { id: 'U' }, role: 'accountant', permissions: ['finance'], isSuperAdmin: true },
  }),
}))
vi.mock('@/lib/tax/access', () => ({ isAccountantFor: async () => true, isChiefAccountantFor: async () => true }))
vi.mock('@/lib/assets/server', () => ({ loadAssets: async () => ({ assets: [] }), monthlyBookTax: () => [] }))
vi.mock('@/lib/kpir/book', async orig => ({
  ...(await orig<object>()),
  buildKpirBook: async () => ({ rows: [], warnings: [] }),
}))

import { POST } from '@/app/api/ksiegowosc/route'
import { proposeEntries } from '@/lib/gl/auto'

beforeEach(() => {
  db = new ChaosDb()
  db.maxRows = 1000
  db.rows('companies').push({ id: 'F', vat_payer: true })
  db.unique('gl_entries', ['company_id', 'source_key'])
})

const sale = (i: number) => ({
  id: `S${String(i).padStart(5, '0')}`,
  company_id: 'F',
  kind: 'VAT',
  status: 'issued',
  number: `FV ${i}/11/2026`,
  issue_date: '2026-11-10',
  sale_date: '2026-11-10',
  currency: 'PLN',
  net_total: 100,
  vat_total: 23,
  gross_total: 123,
  buyer_nip: null,
  buyer_name: 'Klient',
})

describe('„Dekretuj” w miesiącu z ponad 1000 dokumentów', () => {
  it('propozycje obejmują wszystkie faktury, a awaria odczytu to błąd', async () => {
    for (let i = 0; i < 1200; i++) db.rows('sales_invoices').push(sale(i))
    expect(await proposeEntries('F', '2026-11')).toHaveLength(1200)
    db.failWhen(o => o.table === 'bank_transactions')
    await expect(proposeEntries('F', '2026-11')).rejects.toThrow()
  })

  it('kolejne kliknięcie dobiera tylko brakujące dowody, także gdy istnieje ich ponad 1000', async () => {
    for (let i = 0; i < 1200; i++) db.rows('sales_invoices').push(sale(i))
    const click = async () => {
      const res = await POST(
        new Request('http://x/api/ksiegowosc', {
          method: 'POST',
          body: JSON.stringify({ action: 'generate', company_id: 'F', month: '2026-11' }),
        }) as never,
      )
      return { status: res.status, body: await res.json() }
    }
    const first = await click()
    expect(first.status, JSON.stringify(first.body)).toBe(200)
    expect(db.rows('gl_entries')).toHaveLength(1200)
    db.rows('sales_invoices').push(sale(1200))
    const second = await click()
    expect(second.status, JSON.stringify(second.body)).toBe(200)
    expect(db.rows('gl_entries')).toHaveLength(1201)
  })
})
