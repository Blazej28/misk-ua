import { beforeEach, describe, expect, it, vi } from 'vitest'
import { packageInMonth, yearEnd } from '@/lib/service-panel/core'
import { ChaosDb } from './helpers/chaos-supabase'
import { withPackageRpc } from './helpers/package-rpc'

/** Audyt 360° z 22.12.2026: F02 (cennik 2027 w szkicu za grudzień 2026, R18–R19) i F01 w całym „Przygotuj faktury”. */
let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/billing/seller', () => ({ billingCompany: async () => ({ id: 'wystawca' }) }))
vi.mock('@/lib/office-commission/server', () => ({
  officeClientIds: async () => new Set<string>(),
  officeCompanyIds: async () => new Set<string>(),
  verifiedOfficeIds: async () => new Map(),
}))
vi.mock('@/lib/referral-program/server', () => ({
  referralDeductionsFor: async () => null,
}))

import { preparePackageInvoices, savePackages } from '@/lib/service-panel/packages'

const price = (code: string, from: string, name: string, net: number) => ({
  package_code: code,
  valid_from: from,
  name,
  price_net: net,
  yearly_months: 10,
})
const assign = (over: Record<string, unknown> = {}) => {
  db.tables.misk_company_packages = [
    {
      company_id: 'F',
      package_code: 'firma_pro',
      price_override: null,
      discount_pct: 0,
      billing_period: 'month',
      since: '2026-11-01',
      ...over,
    },
  ]
}
const prepare = async (month: string) => {
  const r = await preparePackageInvoices(month, 'op')
  if ('error' in r) throw new Error(r.error)
  return r
}

beforeEach(() => {
  db = withPackageRpc(new ChaosDb())
  db.tables.misk_packages = [
    { code: 'firma_pro', name: 'Premium', price_net: 649, yearly_months: 10, sort: 40, active: true },
    { code: 'firma_plus', name: 'Mały biznes', price_net: 299, yearly_months: 10, sort: 30, active: true },
  ]
  db.tables.misk_package_prices = [
    price('firma_pro', '2026-01-01', 'Premium', 549),
    price('firma_plus', '2026-01-01', 'Biznes', 299),
    price('firma_pro', '2027-01-01', 'Premium', 649),
    price('firma_plus', '2027-01-01', 'Mały biznes', 299),
  ]
  db.tables.companies = [
    {
      id: 'F',
      name: 'Zefir sp. z o.o.',
      nip: '5261040828',
      street: 'Leśna 1',
      postal_code: '00-001',
      city: 'Warszawa',
      is_demo: false,
      created_at: '2026-10-01T10:00:00Z',
      deleted_at: null,
    },
  ]
  db.tables.system_settings = [{ key: 'misk_storage_billing', value: JSON.stringify({ enabled: false }) }]
})

describe('cena z miesiąca usługi', () => {
  it('R18: szkic za 12/2026 po starej cenie, za 1/2027 po nowej', async () => {
    assign()
    expect((await prepare('2026-12')).created).toEqual([{ company: 'Zefir sp. z o.o.', amount: 549 }])
    expect((await prepare('2027-01')).created).toEqual([{ company: 'Zefir sp. z o.o.', amount: 649 }])
  })
  it('usunięty szkic za grudzień przygotowany ponownie ma tę samą kwotę i nazwę pakietu z grudnia', async () => {
    assign({ package_code: 'firma_plus' })
    await prepare('2026-12')
    expect(JSON.stringify(db.rows('sales_invoice_items'))).toContain('pakiet Biznes')
    db.rows('misk_package_invoices')[0].invoice_id = null
    expect((await prepare('2026-12')).created[0].amount).toBe(299)
  })
  it('R19: cena indywidualna zostaje', async () => {
    assign({ price_override: 500 })
    expect((await prepare('2026-12')).created[0].amount).toBe(500)
  })
  it('zapis z chwili przygotowania: pakiet, okres i cena', async () => {
    assign()
    await prepare('2026-12')
    expect(db.rows('misk_package_invoices')[0]).toMatchObject({
      package_code: 'firma_pro',
      billing_period: 'month',
      period_from: '2026-12-01',
      period_to: '2026-12-31',
      snapshot: { monthly: 549, price_from: '2026-01-01', amount: 549 },
    })
  })
  it('pakiet, którego wtedy nie było, ma swoją pierwszą cenę', () => {
    const p = { code: 'mala_spolka', name: 'Mała spółka', price_net: 400, yearly_months: 10 }
    expect(packageInMonth(p, [price('mala_spolka', '2027-01-01', 'Mała spółka', 349)], '2026-12').price_net).toBe(349)
  })
})

describe('płatność roczna', () => {
  it('po próbie jedna faktura za rok, z okresem usługi, a potem dopiero za rok', async () => {
    db.rows('companies')[0].created_at = '2027-01-01T10:00:00Z'
    assign({ billing_period: 'year', since: '2027-01-15' })
    expect((await prepare('2027-01')).created[0].amount).toBe(6490)
    expect(JSON.stringify(db.rows('sales_invoice_items'))).toContain('rok 15.01.2027–14.01.2028')
    expect((await prepare('2027-02')).created).toEqual([])
    expect((await prepare('2028-01')).created[0].amount).toBe(6490)
  })
  it('zmiana daty pakietu albo płatności nie nalicza opłaconego roku drugi raz', async () => {
    assign({ billing_period: 'year', since: '2027-01-15' })
    await prepare('2027-01')
    assign({ billing_period: 'year', since: '2027-05-10' })
    expect((await prepare('2027-05')).skipped[0].reason).toBe('rok pakietu opłacony do 2028-01-14')
    assign({ billing_period: 'month', since: '2027-06-01' })
    expect((await prepare('2027-06')).created).toEqual([])
    expect((await prepare('2028-02')).created[0].amount).toBe(649)
  })
  it('przejście na inny pakiet w opłaconym roku: szkic z uwagą dla obsługi', async () => {
    assign({ package_code: 'firma_plus', billing_period: 'year', since: '2027-01-15' })
    await prepare('2027-01')
    assign({ billing_period: 'month', since: '2027-05-01' })
    const r = await prepare('2027-05')
    expect(r.created[0]).toMatchObject({ amount: 649, note: expect.stringContaining('2028-01-14') })
  })
  it('koniec roku usługi: przełom roku, 29 lutego, 31 dnia', () => {
    expect(yearEnd('2027-01-01')).toBe('2027-12-31')
    expect(yearEnd('2028-02-29')).toBe('2029-02-27')
    expect(yearEnd('2027-08-31')).toBe('2028-08-30')
  })
})

describe('zapis cennika', () => {
  const row = (net: number) => ({
    code: 'firma_pro',
    name: 'Premium',
    price_net: net,
    yearly_months: 10,
    included_gb: 50,
    included_wa: 0,
    included_questions: 0,
    included_docs: 0,
    included_photos: 0,
    active: true,
  })
  it('nowa cena od wybranego miesiąca nie zmienia wcześniejszych', async () => {
    expect(await savePackages([row(699)], 'op', '2027-03')).toEqual({})
    assign()
    expect((await prepare('2027-02')).created[0].amount).toBe(649)
    expect((await prepare('2027-03')).created[0].amount).toBe(699)
  })
  it('data przed nowszą ceną jest odrzucana i nic się nie zapisuje', async () => {
    expect((await savePackages([row(699)], 'op', '2026-12')).error).toContain('od 01.2027 jest już nowsza cena')
    expect(db.rows('misk_packages')[0].price_net).toBe(649)
  })
  it('zmiana samych limitów nie tworzy nowej ceny', async () => {
    expect(await savePackages([{ ...row(649), included_gb: 60 }], 'op', '2026-12')).toEqual({})
    expect(db.rows('misk_package_prices')).toHaveLength(4)
  })
})
