import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb, type OpInfo } from './helpers/chaos-supabase'
import { withPackageRpc } from './helpers/package-rpc'

/**
 * Reaudyt 360° z 22.12.2026 (NEW-PKG-01–04): awaria w połowie zapisu, anulowana faktura za rok, zły miesiąc.
 * Wycofanie transakcji i równoległość w prawdziwej bazie: tests/db/pakiety-zapis.test.ts.
 */
let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/billing/seller', () => ({ billingCompany: async () => ({ id: 'wystawca' }) }))
/** Konta biur (officeCompanyIds) – biuro świeżo po rejestracji nie ma jeszcze klientów. */
const biura = new Set<string>()
const klienciBiur = new Set<string>()
vi.mock('@/lib/office-commission/server', () => ({
  officeClientIds: async () => klienciBiur,
  officeCompanyIds: async () => biura,
  verifiedOfficeIds: async () => new Map(),
}))
vi.mock('@/lib/referral-program/server', () => ({
  referralDeductionsFor: async () => null,
}))

import { preparePackageInvoices, savePackages, setCompanyPackage } from '@/lib/service-panel/packages'

const price = (code: string, name: string, net: number) => ({
  package_code: code,
  valid_from: '2026-01-01',
  name,
  price_net: net,
  yearly_months: 10,
})
const assign = (over: Record<string, unknown> = {}) => {
  db.tables.misk_company_packages = [
    {
      company_id: 'F',
      package_code: 'firma_pro',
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
/** Awaria przy pierwszym zapisie, który spełnia warunek (zapytanie rzuca wyjątek, jak zerwane połączenie). */
const crashOnce = (hit: (o: OpInfo) => boolean) => {
  let done = false
  db.before(o => {
    if (done || !hit(o)) return
    done = true
    throw new Error('zerwane połączenie')
  })
}

beforeEach(() => {
  biura.clear()
  klienciBiur.clear()
  db = withPackageRpc(new ChaosDb())
  db.unique('misk_package_invoices', ['company_id', 'month'])
  db.tables.misk_packages = [
    { code: 'firma_pro', name: 'Premium', price_net: 649, yearly_months: 10, sort: 40, active: true },
    { code: 'firma_plus', name: 'Mały biznes', price_net: 299, yearly_months: 10, sort: 30, active: true },
  ]
  db.tables.misk_package_prices = [price('firma_pro', 'Premium', 649), price('firma_plus', 'Mały biznes', 299)]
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

describe('NEW-PKG-01: cennik', () => {
  it('błąd zapisu katalogu nie zostawia nowej ceny w historii', async () => {
    const row = (code: string, name: string, net: number) => ({
      code,
      name,
      price_net: net,
      yearly_months: 10,
      included_gb: 1,
      included_wa: 0,
      included_questions: 0,
      included_docs: 0,
      included_photos: 0,
    })
    db.failWhen(o => (o.table === 'misk_packages' && o.op === 'update') || o.table === 'misk_save_packages')
    const r = await savePackages(
      [row('firma_pro', 'Premium', 749), row('firma_plus', 'Mały biznes', 399)],
      'op',
      '2027-02',
    )
    expect(r.error).toBeTruthy()
    expect(db.rows('misk_package_prices').map(p => p.price_net)).toEqual([649, 299])
    expect(db.rows('misk_packages').map(p => p.price_net)).toEqual([649, 299])
  })
})

describe('NEW-PKG-02: szkic faktury', () => {
  it('awaria w połowie i ponowienie: jeden szkic, jedna pozycja, jeden znacznik', async () => {
    assign()
    crashOnce(o => o.table === 'misk_replace_invoice_items' || o.table === 'misk_create_package_invoice')
    await prepare('2027-02').catch(() => undefined)
    await prepare('2027-02')
    expect(db.rows('sales_invoices')).toHaveLength(1)
    expect(db.rows('sales_invoice_items')).toHaveLength(1)
    expect(db.rows('misk_package_invoices')).toHaveLength(1)
  })
})

describe('NEW-PKG-03: przydział i anulowany rok', () => {
  it('bez wpisu w historii nie ma zmiany przydziału', async () => {
    assign({ price_override: 500 })
    db.failWhen(o => o.table === 'misk_company_package_history' || o.table === 'misk_set_company_package')
    const r = await setCompanyPackage(
      'F',
      { package_code: 'firma_pro', price_override: 888, billing_period: 'month', since: '2026-11-01' },
      'op',
    )
    expect(r.error).toBeTruthy()
    expect(db.rows('misk_company_packages')[0].price_override).toBe(500)
  })

  const paidYear = async (invoice: Record<string, unknown>) => {
    assign({ billing_period: 'year', since: '2027-01-15' })
    await prepare('2027-01')
    Object.assign(db.rows('sales_invoices')[0], invoice)
    assign({ billing_period: 'month', since: '2027-05-01' })
    return prepare('2027-05')
  }
  it.each([
    ['szkic', { status: 'draft' }],
    ['wystawiona', { status: 'issued' }],
    ['zapłacona', { status: 'issued', payment_status: 'paid', paid_amount: 7982.7 }],
  ])('faktura za rok – %s: rok dalej opłacony', async (_n, inv) => {
    expect((await paidYear(inv)).skipped[0].reason).toBe('rok pakietu opłacony do 2028-01-14')
  })
  it('anulowana bez wpłaty: nie blokuje, jest szkic za miesiąc', async () => {
    expect((await paidYear({ status: 'cancelled' })).created[0].amount).toBe(649)
  })
  it('anulowana z wpłatą: bez automatycznej faktury, do sprawdzenia', async () => {
    const r = await paidYear({ status: 'cancelled', payment_status: 'partial', paid_amount: 100 })
    expect(r.created).toEqual([])
    expect(r.skipped[0].reason).toContain('anulowana, ale ma wpłatę')
  })
  it('skorygowana do zera (jedyna droga po KSeF): nie blokuje; korekta części kwoty blokuje', async () => {
    const kor = (gross: number) => {
      db.tables.sales_invoices = db.rows('sales_invoices').filter(i => i.kind !== 'KOR')
      db.rows('sales_invoices').push({
        id: 'kor',
        kind: 'KOR',
        status: 'issued',
        corrected_invoice_id: db.rows('sales_invoices')[0].id,
        gross_total: gross,
      })
    }
    await paidYear({ status: 'issued' })
    kor(-1000)
    expect((await prepare('2027-05')).skipped[0].reason).toContain('opłacony do 2028-01-14')
    kor(-7982.7)
    expect((await prepare('2027-05')).created[0].amount).toBe(649)
  })
  it('ten sam miesiąc po anulowaniu: nowy szkic zamiast „już przygotowana”, ale tylko raz', async () => {
    assign()
    await prepare('2027-02')
    db.rows('sales_invoices')[0].status = 'cancelled'
    const r = await prepare('2027-02')
    expect(r.created[0]).toMatchObject({ amount: 649, note: expect.stringContaining('anulowana') })
    expect((await prepare('2027-02')).skipped[0].reason).toBe('faktura za ten miesiąc już przygotowana')
    expect(db.rows('misk_package_invoices')).toHaveLength(1)
  })
})

it('pakiet płaci się tylko co miesiąc, także gdy ktoś przyśle płatność roczną', async () => {
  await setCompanyPackage('F', { package_code: 'firma_pro', billing_period: 'year', since: '2027-01-01' }, 'op')
  expect(db.rows('misk_company_packages')[0].billing_period).toBe('month')
})

describe('NEW-PKG-04: miesiąc', () => {
  it.each(['2026-13', '2026-00', '2026-1', ''])('„%s” jest odrzucany przed jakimkolwiek zapytaniem', async m => {
    expect(await preparePackageInvoices(m, 'op')).toEqual({ error: expect.any(String) })
    expect(db.log).toEqual([])
  })
})

describe('biuro rachunkowe: wszystko w cenie 11%', () => {
  it('nowe biuro bez klientów nie dostaje faktury za pakiet', async () => {
    assign()
    biura.add('F')
    const r = await prepare('2026-12')
    expect(r.created).toEqual([])
    expect(r.skipped).toEqual([expect.objectContaining({ company: 'Zefir sp. z o.o.' })])
    expect(db.tables.misk_package_invoices ?? []).toEqual([])
  })
})

describe('klient biura rachunkowego: 129 zł mniej', () => {
  it('faktura za Mały biznes ma 170 zł bez promocji 50%; ta sama firma bez biura ma promocję, a nie 129 zł mniej', async () => {
    assign({ package_code: 'firma_plus' })
    klienciBiur.add('F')
    db.tables.misk_company_promotions = [
      { company_id: 'F', code: 'start-2027', free_until: null, discount_pct: 50, discount_until: '2027-12-31' },
    ]
    expect((await prepare('2026-12')).created).toEqual([expect.objectContaining({ amount: 170 })])
    klienciBiur.clear()
    expect((await prepare('2027-01')).created).toEqual([expect.objectContaining({ amount: 149.5 })])
  })
})
