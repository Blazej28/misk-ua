import { IS_UA } from '@/lib/country'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Od 1.01.2026 paragon bez NIP nabywcy nie jest dowodem w KPiR (Dz.U. 2025 poz. 1299): czeka na decyzję,
// a po niej jest kosztem w kwocie brutto, bez odliczenia VAT.

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/assets/server', async orig => ({
  ...(await orig<object>()),
  loadAssets: async () => ({ assets: [] }),
}))
vi.mock('@/lib/jpk/vat-register', async orig => ({
  ...(await orig<object>()),
  buildVatRegister: async () => ({ sales: [], purchases: [], taxDue: 0, taxDeductible: 0, warnings: [] }),
}))

import { computeMonthState } from '@/lib/closing/state'
import { buildKpirBook } from '@/lib/kpir/book'

const C = '00000000-0000-4000-8000-0000000000c1'
const doc = (id: string, extra: object = {}) => ({
  id,
  company_id: C,
  document_type: 'receipt',
  file_name: `${id}.jpg`,
  month: null,
  doc_date: '2026-11-10',
  ai_net_amount: 100,
  ai_vat_amount: 23,
  ai_gross_amount: 123,
  ...extra,
})
const row = async (id: string, year = 2026) =>
  (await buildKpirBook(C, year)).rows.find(r => r.key === `doc:${id}`) as { k13: number; excluded: boolean }

beforeEach(() => {
  db = new ChaosDb()
  db.tables.companies = [{ id: C, name: 'Firma', vat_payer: true, tax_form: 'liniowy' }]
  db.tables.documents = [doc('p')]
})

describe('paragon bez NIP', () => {
  it.skipIf(IS_UA)('nie wchodzi do KPiR ani do wyniku miesiąca, a program mówi, co zrobić', async () => {
    const book = await buildKpirBook(C, 2026)
    expect(book.rows[0]).toMatchObject({ key: 'doc:p', excluded: true })
    expect(book.months[10].costs).toBe(0)
    expect(book.warnings.join(' ')).toContain('poproś sprzedawcę o fakturę')
    const state = await computeMonthState(C, '2026-11')
    expect(state.totals).toMatchObject({ costs: 0, vat_deductible: 0 })
    expect(state.warnings.join(' ')).toContain('poproś sprzedawcę o fakturę')
  })

  it('po „Przywróć do księgi” jest kosztem brutto bez odliczenia VAT', async () => {
    db.tables.kpir_overrides = [{ company_id: C, source_key: 'doc:p', excluded: false }]
    expect(await row('p')).toMatchObject({ k13: 123, excluded: false })
    const state = await computeMonthState(C, '2026-11')
    expect(state.totals).toMatchObject({ costs: 123, vat_deductible: 0 })
  })

  it('faktura kosztowa zostaje netto, a paragon z 2025 r. nadal wchodzi sam', async () => {
    db.tables.documents = [doc('f', { document_type: 'cost_invoice' }), doc('s', { doc_date: '2025-12-30' })]
    expect(await row('f')).toMatchObject({ k13: 100, excluded: false })
    expect(await row('s', 2025)).toMatchObject({ k13: 123, excluded: false })
  })
})
