import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MaxRowsDb } from './helpers/max-rows-supabase'

let db = new MaxRowsDb()
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/invoicing/nbu', () => ({
  getNbuRate: async () => ({ rate: 4.3, date: '2026-12-31', table: '252/A/NBP/2026' }),
}))

const CO = 'co-1'
const sale = (id: string, o: Record<string, unknown> = {}) =>
  db.rows('sales_invoices').push({
    id,
    company_id: CO,
    status: 'issued',
    kind: 'VAT',
    number: id,
    issue_date: '2026-11-10',
    currency: 'EUR',
    exchange_rate: 4.2,
    net_total: 1000,
    vat_total: 0,
    gross_total: 1000,
    ksef_number: null,
    payment_status: 'unpaid',
    paid_amount: 0,
    paid_at: null,
    ...o,
  })
const imported = (id: string, o: Record<string, unknown> = {}) =>
  db.rows('ksef_imported_invoices').push({
    id,
    company_id: CO,
    subject_type: 'Subject2',
    review_status: 'accepted',
    ksef_number: `K-${id}`,
    invoice_number: id,
    issue_date: '2026-11-10',
    currency: 'EUR',
    exchange_rate: 4.2,
    gross_amount: 1000,
    net_pln: 4200,
    vat_pln: 0,
    payment_status: 'unpaid',
    paid_amount: 0,
    paid_at: null,
    ...o,
  })
const open = async () => {
  const { loadFxValuation } = await import('@/lib/gl/fx-valuation-server')
  const { rows } = await loadFxValuation(CO, 2026)
  return {
    docs: rows.map(r => `${r.doc}:${r.remaining}`).sort(),
    diff: Math.round(rows.reduce((s, r) => s + r.diff, 0) * 100) / 100,
  }
}

beforeEach(() => {
  db = new MaxRowsDb()
})

describe('wycena walut na 31.12: kopie z KSeF i korekty', () => {
  it('faktura z aplikacji i jej kopia z KSeF liczą się raz', async () => {
    sale('FV1', { ksef_number: 'K-1' })
    imported('kopia', { subject_type: 'Subject1', ksef_number: 'K-1', invoice_number: 'FV1' })
    expect(await open()).toEqual({ docs: ['FV1:1000'], diff: 100 })
  })

  it('zapłacona faktura z aplikacji nie wraca do wyceny przez kopię z KSeF', async () => {
    sale('FV1', { ksef_number: 'K-1', payment_status: 'paid' })
    db.rows('sales_invoice_payments').push({ id: 'p1', invoice_id: 'FV1', amount: 1000, payment_date: '2026-12-01' })
    imported('kopia', { subject_type: 'Subject1', ksef_number: 'K-1', invoice_number: 'FV1' })
    expect(await open()).toEqual({ docs: [], diff: 0 })
  })

  it('nierozliczona korekta na minus zmniejsza wycenianą należność i zobowiązanie', async () => {
    sale('FV1')
    sale('KOR1', { kind: 'KOR', net_total: -400, gross_total: -400 })
    expect((await open()).diff).toBe(60)
    imported('Z1')
    imported('ZK1', { gross_amount: -300, net_pln: -1260 })
    // zobowiązanie 700 EUR zdrożało o 70 zł: 60 − 70
    expect((await open()).diff).toBe(-10)
  })

  it('sprzedaż oznaczona jako zapłacona bez wpisanej wpłaty nie jest otwarta; zapłacona po 31.12 jest', async () => {
    sale('FV1', { payment_status: 'paid', paid_at: '2026-12-05' })
    sale('FV2', { payment_status: 'paid', paid_at: '2027-01-05' })
    expect((await open()).docs).toEqual(['FV2:1000'])
  })
})
