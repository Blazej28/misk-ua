import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Macierz C01–C20 i COMM-01–04 z audytu „Billing Chaos 360°” (22.12.2026): opłata MiSK od faktur biur przy zdarzeniach
// w złej kolejności, utraconych odpowiedziach, równoczesnych korektach i wyłączeniu biura po wystawieniu.

let db: ChaosDb
/** Zachowanie wystawiania i zapisu pozycji w danym teście (utrata odpowiedzi). */
let issueMode: 'ok' | 'commit-error' | 'commit-throw' | 'refuse' = 'ok'
let itemsMode: 'ok' | 'commit-throw' = 'ok'
let nr = 0

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/billing/seller', () => ({
  billingCompany: async () => ({ id: 'MISK', name: 'MiSK', nip: '9542901863' }),
}))
vi.mock('@/lib/referral-program/server', () => ({
  companyCredit: async () => null,
  recordInvoiceLines: async () => {},
}))
vi.mock('@/lib/invoicing/misk-delivery', () => ({ withdrawSalesInvoiceQuietly: async () => {} }))
vi.mock('@/lib/invoicing/invoice-service', async orig => {
  const real = await orig<typeof import('@/lib/invoicing/invoice-service')>()
  return {
    ...real,
    sellerSnapshot: async () => ({
      nip: '5261040822',
      name: 'Biuro',
      address: 'Prosta 1',
      postal_code: '00-001',
      city: 'Warszawa',
      country: 'PL',
      email: null,
    }),
    saveItems: async (id: string, items: Record<string, unknown>[]) => {
      const err = await real.saveItems(id, items)
      if (itemsMode === 'commit-throw') throw new Error('fetch failed')
      return err
    },
    issueInvoice: async (id: string) => {
      if (issueMode === 'refuse') return { error: 'odmowa' }
      const number = `M/${++nr}`
      await db.from('sales_invoices').update({ status: 'issued', number }).eq('id', id)
      if (issueMode === 'commit-throw') throw new Error('fetch failed')
      if (issueMode === 'commit-error') return { error: 'timeout' }
      return { number }
    },
  }
})

import {
  processOfficeCancellation as cancelled,
  processOfficeInvoice as issued,
  recoverPendingCommissions,
  syncOfficeCommissions,
} from '@/lib/office-commission/server'

import { officeFeeForUser } from '@/lib/office-commission/office-fee'

type Row = Record<string, unknown>
const NIP = '7010000004'
const ledger = () => db.rows('office_commissions')
const of = (source: string, reason = 'invoice') =>
  ledger().find(r => r.source_invoice_id === source && r.reason === reason)
const balance = () =>
  Math.round(
    ledger()
      .filter(r => r.status === 'issued')
      .reduce((s, r) => s + Number(r.amount), 0) * 100,
  ) / 100
const miskInvoices = () => db.rows('sales_invoices').filter(i => i.company_id === 'MISK')
const settings = (over: Row = {}) => {
  db.tables.system_settings = [
    {
      key: 'office_commission',
      value: JSON.stringify({ enabled: true, pct: 11, startDate: '2026-12-08', vatRate: '23', ...over }),
    },
  ]
}
const office = (over: Row = {}) => Object.assign(db.rows('office_commission_offices')[0], over)
const source = (id: string, net: number, over: Row = {}) => {
  const row = {
    id,
    company_id: 'B',
    kind: 'VAT',
    status: 'issued',
    number: `FV/${id}`,
    issue_date: '2026-12-10',
    net_total: net,
    currency: 'UAH',
    exchange_rate: null,
    buyer_nip: NIP,
    buyer_name: 'Klient',
    corrected_invoice_id: null,
    ...over,
  }
  db.rows('sales_invoices').push(row)
  return row
}
const kor = (id: string, net: number, of: string, over: Row = {}) =>
  source(id, net, { kind: 'KOR', corrected_invoice_id: of, issue_date: '2027-04-10', ...over })
/** Promocja 5,5% kończy się przed datą korekt – stawka „bieżąca” korekty to 11%. */
const promo = () =>
  db.rows('misk_office_promotions').push({
    company_id: 'B',
    registered_at: '2026-12-01T10:00:00Z',
    promo_pct: 5.5,
    promo_until: '2027-03-01',
    target_pct: 11,
  })
/** Wiersze w toku starzeją się o godzinę: przebieg został przerwany. */
const age = () => ledger().forEach(r => (r.created_at = new Date(Date.now() - 3600_000).toISOString()))
const set = (id: string, over: Row) =>
  Object.assign(
    db.rows('sales_invoices').find(i => i.id === id)!,
    over,
  )

beforeEach(() => {
  db = new ChaosDb()
  db.clock = Date.now()
  db.unique('office_commissions', ['source_invoice_id', 'reason'])
  db.unique(
    'office_commissions',
    ['corrects_commission_id'],
    r => r.status === 'pending' || r.status === 'draft', // scripts/485-prowizja-biur-uszczelnienie.sql
  )
  issueMode = 'ok'
  itemsMode = 'ok'
  nr = 0
  settings()
  db.tables.companies = [
    { id: 'B', name: 'Biuro', nip: '5261040822', deleted_at: null },
    { id: 'K', name: 'Klient', nip: NIP, deleted_at: null },
  ]
  db.tables.company_users = [
    { user_id: 'U', company_id: 'B', role: 'company_owner' },
    { user_id: 'U', company_id: 'K', role: 'accountant' },
  ]
  db.tables.office_commission_offices = [{ company_id: 'B', enabled: true, pct: null, status: 'verified' }]
})

describe('utracone odpowiedzi (C01–C07, C13, C14, COMM-03)', () => {
  it('C01: wystawiono, potem wyjątek → odzyskanie podpina tę samą fakturę', async () => {
    source('1', 1000)
    issueMode = 'commit-throw'
    await issued('1').catch(() => {})
    issueMode = 'ok'
    age()
    await recoverPendingCommissions(db as never)
    expect(of('1')!.status).toBe('issued')
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C02: wystawiono, odpowiedź to błąd → od razu „wystawiona”', async () => {
    source('1', 1000)
    issueMode = 'commit-error'
    await issued('1')
    expect(of('1')!.status).toBe('issued')
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C03: wiersz zapisany, odpowiedź utracona → ponowienie wystawia jedną fakturę', async () => {
    source('1', 1000)
    let lost = false
    const from = db.from.bind(db)
    db.from = (t: string) => {
      const q = from(t)
      if (t !== 'office_commissions' || lost) return q
      const insert = q.insert.bind(q)
      q.insert = (rows: Row | Row[]) => {
        lost = true
        const r = insert(rows).select()
        r.single = async () => {
          await r.maybeSingle()
          return { data: null, error: { message: 'timeout' } }
        }
        return r
      }
      return q
    }
    await issued('1').catch(() => {})
    age()
    await syncOfficeCommissions()
    expect(of('1')!.status).toBe('issued')
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C04: ostatni zapis stanu nie wszedł → uzgodnienie po UUID', async () => {
    source('1', 1000)
    let on = true
    db.failWhen(
      o => on && o.table === 'office_commissions' && o.op === 'update' && (o.payload as Row).status === 'issued',
    )
    await issued('1').catch(() => {})
    on = false
    age()
    await syncOfficeCommissions()
    expect(of('1')!.status).toBe('issued')
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C05: osierocony FV/1 nie bierze faktury od FV/10', async () => {
    source('1', 1000)
    ledger().push({
      id: 'C1',
      office_company_id: 'B',
      source_invoice_id: '1',
      source_number: 'FV/1',
      reason: 'invoice',
      corrects_commission_id: null,
      base_net: 1000,
      pct: 11,
      amount: 110,
      status: 'pending',
      planned_invoice_id: 'nie-powstala',
      created_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    db.rows('sales_invoices').push({
      id: 'fee10',
      company_id: 'MISK',
      status: 'issued',
      created_by: 'office-commission',
      buyer_nip: '5261040822',
      created_at: new Date(Date.now() - 3590_000).toISOString(),
      sales_invoice_items: [{ name: 'Prowizja FV/10' }],
    })
    await recoverPendingCommissions(db as never)
    expect(of('1')!.commission_invoice_id ?? null).toBeNull()
    expect(of('1')!.status).toBe('error')
  })
  it.each([
    ['w toku', 'pending', null],
    ['oznaczony jako przerwany', 'error', 'Przerwane przed wystawieniem faktury – ponowienie automatyczne'],
  ])('dawny wiersz bez UUID (%s) → tylko raport, bez drugiej opłaty', async (_n, status, error) => {
    source('1', 1000)
    ledger().push({
      id: 'C1',
      office_company_id: 'B',
      source_invoice_id: '1',
      source_number: 'FV/1',
      reason: 'invoice',
      corrects_commission_id: null,
      base_net: 1000,
      pct: 11,
      amount: 110,
      status,
      error,
      planned_invoice_id: null,
      commission_invoice_id: null,
      created_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    const before = db.rows('sales_invoices').length
    await syncOfficeCommissions()
    await issued('1', { retry: true })
    expect(db.rows('sales_invoices')).toHaveLength(before)
    expect(ledger()).toHaveLength(1)
    expect(of('1')!.error).toMatch(/rozlicz ją ręcznie/)
  })

  it('C06: szkic zapisany, potem wyjątek; ręczne wystawienie szkicu trafia do rejestru', async () => {
    source('1', 1000)
    itemsMode = 'commit-throw'
    await issued('1').catch(() => {})
    itemsMode = 'ok'
    age()
    await syncOfficeCommissions()
    expect(of('1')!.status).toBe('draft')
    Object.assign(miskInvoices()[0], { status: 'issued', number: 'M/reczna' })
    await syncOfficeCommissions()
    expect(of('1')!.status).toBe('issued')
    expect(miskInvoices()).toHaveLength(1)
  })
  it('szkic usunięty ręcznie → opłata nalicza się od nowa, jeden raz', async () => {
    source('1', 1000)
    issueMode = 'refuse'
    await issued('1')
    expect(of('1')!.status).toBe('draft')
    db.tables.sales_invoices = db.rows('sales_invoices').filter(i => i.company_id !== 'MISK')
    issueMode = 'ok'
    await syncOfficeCommissions()
    expect(of('1')!.status).toBe('issued')
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C07: zdarzenie po odzyskaniu z błędem → jedna faktura', async () => {
    source('1', 1000)
    ledger().push({
      id: 'C1',
      office_company_id: 'B',
      source_invoice_id: '1',
      reason: 'invoice',
      corrects_commission_id: null,
      status: 'pending',
      planned_invoice_id: 'nie-powstala',
      created_at: new Date(Date.now() - 3600_000).toISOString(),
    })
    await recoverPendingCommissions(db as never)
    await issued('1', { retry: true })
    await issued('1', { retry: true })
    expect(balance()).toBe(110)
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C13: cron i zdarzenie równocześnie → jedna faktura', async () => {
    source('1', 1000)
    await Promise.all([issued('1'), syncOfficeCommissions(), issued('1')])
    expect(balance()).toBe(110)
    expect(miskInvoices()).toHaveLength(1)
  })
  it('C14: cron domyka szkic, który faktycznie jest wystawiony', async () => {
    source('1', 1000)
    issueMode = 'refuse'
    await issued('1')
    Object.assign(miskInvoices()[0], { status: 'issued', number: 'M/1' })
    await syncOfficeCommissions()
    expect(of('1')!.status).toBe('issued')
  })
})

describe('kolejność zdarzeń (C08–C12, C15, CH-C01)', () => {
  it('C08: korekta w dół przed fakturą pierwotną czeka na jej stawkę', async () => {
    promo()
    source('1', 1000)
    kor('2', -200, '1')
    await issued('2')
    expect(ledger()).toHaveLength(0)
    await issued('1')
    expect(balance()).toBe(44)
    expect(of('2')).toMatchObject({ pct: 5.5, amount: -11 })
  })
  it('C09: korekta w górę przed fakturą pierwotną czeka na jej stawkę (55 + 11, nie 77)', async () => {
    promo()
    source('1', 1000)
    kor('2', 200, '1')
    await issued('2')
    expect(ledger()).toHaveLength(0)
    await issued('1')
    expect(balance()).toBe(66)
  })
  it('C10: korekta korekty przed korektą i fakturą', async () => {
    promo()
    source('1', 1000)
    kor('2', -200, '1')
    kor('3', -100, '2')
    await issued('3')
    await issued('2')
    await issued('1')
    expect(of('2')!.amount).toBe(-11)
    expect(of('3')!.amount).toBe(-5.5)
    expect(balance()).toBe(38.5)
  })
  it('C11: faktura pierwotna „w toku” → korekta czeka i dolicza się po odzyskaniu', async () => {
    promo()
    source('1', 1000)
    issueMode = 'commit-throw'
    await issued('1').catch(() => {})
    issueMode = 'ok'
    kor('2', 200, '1')
    await issued('2')
    expect(of('2')).toBeUndefined()
    age()
    await syncOfficeCommissions()
    expect(balance()).toBe(66)
  })
  it('każda kolejność czterech zdarzeń daje to samo saldo, także gdy korekta schodzi poniżej zera', async () => {
    const ids = ['1', '2', '3', '4']
    const perms = (a: string[]): string[][] =>
      a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(p => [x, ...p]))
    for (const order of perms(ids)) {
      db.tables.office_commissions = []
      db.tables.sales_invoices = []
      db.tables.misk_office_promotions = []
      promo()
      source('1', 1000)
      kor('2', -1200, '1')
      kor('3', 400, '2')
      kor('4', 100, '1')
      for (const id of order) await issued(id)
      expect([order.join(), balance()]).toEqual([order.join(), 16.5])
    }
  })
  it('C12: faktura biura anulowana, gdy opłata była „w toku” → saldo 0', async () => {
    source('1', 1000)
    issueMode = 'commit-throw'
    await issued('1').catch(() => {})
    issueMode = 'ok'
    set('1', { status: 'cancelled' })
    await cancelled('1')
    age()
    await syncOfficeCommissions()
    expect(balance()).toBe(0)
  })
  it('C15: cron w kolejności dat → 55 + 11', async () => {
    promo()
    source('1', 1000)
    kor('2', 200, '1')
    await syncOfficeCommissions()
    expect(balance()).toBe(66)
  })
  it('korekta faktury, od której opłaty nie było (przed startem), nic nie nalicza', async () => {
    source('1', 1000, { issue_date: '2026-11-10' })
    kor('2', 200, '1')
    await issued('1')
    await issued('2')
    await syncOfficeCommissions()
    expect(balance()).toBe(0)
  })
})

describe('wyłączenie po wystawieniu (C16, C17, C19) i koniec współpracy (COMM-01)', () => {
  const off: [string, () => unknown][] = [
    ['C16: biuro wyłączone', () => office({ enabled: false })],
    ['biuro nie jest już zweryfikowane', () => office({ status: 'rejected' })],
    ['C17: opłata wyłączona globalnie', () => settings({ enabled: false })],
    ['C19: późniejsza data startu', () => settings({ startDate: '2027-06-01' })],
    ['koniec relacji z klientem', () => (db.tables.company_users = [])],
  ]
  it.each(off)('%s → anulowanie faktury biura i tak cofa opłatę', async (_, turnOff) => {
    source('1', 1000)
    await issued('1')
    set('1', { status: 'cancelled' })
    turnOff()
    await syncOfficeCommissions()
    expect(balance()).toBe(0)
  })
  it.each(off)('%s → korekta w dół i tak zmniejsza opłatę (cron i zdarzenie)', async (_, turnOff) => {
    source('1', 1000)
    await issued('1')
    turnOff()
    kor('2', -200, '1')
    await issued('2')
    expect(balance()).toBe(88)
    kor('3', -100, '1')
    await syncOfficeCommissions()
    expect(balance()).toBe(77)
  })
  it('wyłączenie blokuje nowe obciążenia: nową fakturę i korektę w górę', async () => {
    source('1', 1000)
    await issued('1')
    settings({ enabled: false })
    source('5', 500)
    kor('2', 200, '1')
    await syncOfficeCommissions()
    await issued('5')
    await issued('2')
    expect(balance()).toBe(110)
  })
  it('korektę wystawia ta firma, która wystawiła fakturę za opłatę', async () => {
    source('1', 1000)
    await issued('1')
    Object.assign(miskInvoices()[0], { company_id: 'STARY' })
    kor('2', -200, '1')
    await issued('2')
    expect(miskInvoices()).toHaveLength(0)
    expect(db.rows('sales_invoices').filter(i => i.company_id === 'STARY')).toHaveLength(2)
  })
})

describe('równoczesne korekty (COMM-02)', () => {
  it('dwie korekty po −600 od 1000 грн schodzą do zera, nie niżej', async () => {
    source('1', 1000)
    await issued('1')
    kor('2', -600, '1')
    kor('3', -600, '1')
    await Promise.all([issued('2'), issued('3')])
    await syncOfficeCommissions()
    expect(balance()).toBe(0)
    // Każda następna korekta zaczyna od kwoty, na której skończyła poprzednia
    const lines = db.rows('sales_invoice_items')
    expect(lines.filter(l => l.is_before).map(l => Number(l.unit_price))).toEqual([110, 44])
  })
})

describe('waluta, role i awarie odczytu (COMM-04)', () => {
  it('waluta bez kursu → widoczny błąd, a po uzupełnieniu kursu opłata', async () => {
    source('1', 1000, { currency: 'EUR' })
    const r = await issued('1')
    expect(r.status).toBe('error')
    expect(of('1')!.status).toBe('error')
    expect(String(of('1')!.error)).toMatch(/kurs/i)
    set('1', { exchange_rate: 4.25 })
    await syncOfficeCommissions()
    expect(balance()).toBe(467.5)
  })
  it('korekta bez kursu liczy się po kursie faktury pierwotnej', async () => {
    source('1', 1000, { currency: 'EUR', exchange_rate: 4 })
    await issued('1')
    kor('2', -500, '1', { currency: 'EUR' })
    await issued('2')
    expect(balance()).toBe(220)
  })
  it('administrator biura jako księgowy klienta też oznacza klienta biura', async () => {
    db.rows('company_users')[1].role = 'accountant_admin'
    source('1', 1000)
    await issued('1')
    expect(balance()).toBe(110)
  })
  it('pracownik innej firmy nie robi z niej klienta biura', async () => {
    db.rows('company_users')[1].role = 'employee'
    source('1', 1000)
    expect((await issued('1')).status).toBe('not_client')
  })
  it.each(['system_settings', 'misk_office_promotions', 'company_users', 'office_commission_offices'])(
    'awaria odczytu %s to błąd do ponowienia, nie inna stawka ani „brak opłaty”',
    async table => {
      promo()
      source('1', 1000)
      let on = true
      db.failWhen(o => on && o.table === table && o.op === 'select')
      await expect(issued('1')).rejects.toThrow()
      on = false
      await issued('1')
      expect(balance()).toBe(55)
    },
  )
})

describe('historyczna stawka i VAT (C18, C20)', () => {
  it('wiersz zapamiętuje stawkę, VAT, walutę i kurs z chwili naliczenia', async () => {
    source('1', 1000, { currency: 'EUR', exchange_rate: 4 })
    await issued('1')
    expect(of('1')).toMatchObject({ pct: 11, vat_rate: '23', source_currency: 'EUR', exchange_rate: 4, base_net: 4000 })
  })
  it('C18: korekta ma stawkę VAT faktury pierwotnej, nie bieżącą', async () => {
    source('1', 1000)
    await issued('1')
    settings({ vatRate: '8' })
    kor('2', -200, '1')
    await issued('2')
    expect(of('2')!.vat_rate).toBe('23')
    expect(new Set(db.rows('sales_invoice_items').map(i => i.vat_rate))).toEqual(new Set(['23']))
  })
  it('C20: faktura przy stawce 0% zostawia ślad z powodem, a jej korekta też jest za 0 грн', async () => {
    office({ pct: 0 })
    source('1', 1000)
    await issued('1')
    expect(of('1')).toMatchObject({ status: 'skipped', amount: 0, pct: 0, zero_reason: 'rate_zero' })
    office({ pct: null })
    kor('2', 200, '1')
    await issued('2')
    expect(of('2')).toMatchObject({ status: 'skipped', amount: 0, zero_reason: 'root_zero' })
    expect(miskInvoices()).toHaveLength(0)
  })
})

describe('karta „Twoja opłata za MiSK” zgodna z rejestrem (COMM-05)', () => {
  const NOW = Date.parse('2026-12-20T12:00:00Z')
  const fee = async () => (await officeFeeForUser('U', NOW))[0]
  beforeEach(() => {
    db.rows('company_users')[0].companies = { id: 'B', name: 'Biuro', created_at: null, is_demo: false }
  })
  it('faktura sprzed startu opłaty nie jest doliczana', async () => {
    source('1', 1000, { issue_date: '2026-12-02' })
    expect(await fee()).toMatchObject({ charging: true, due: 0, invoiced: 1000 })
  })
  it('naliczone 55 грн zostaje 55 грн po zmianie ustawień i po odejściu klienta', async () => {
    promo()
    source('1', 1000)
    await issued('1')
    db.tables.misk_office_promotions = []
    expect((await fee()).due).toBe(55)
    db.rows('company_users').pop()
    expect((await fee()).due).toBe(55)
    settings({ enabled: false })
    expect((await fee()).due).toBe(55)
  })
  it('jeszcze nienaliczona korekta: szacunek po stawce faktury pierwotnej z poprzedniego okresu', async () => {
    db.rows('misk_office_promotions').push({
      company_id: 'B',
      registered_at: '2026-09-15T10:00:00Z',
      promo_pct: 5.5,
      promo_until: '2026-12-15',
      target_pct: 11,
    })
    source('1', 2000, { issue_date: '2026-11-30' })
    settings({ startDate: '2026-11-01' })
    await issued('1')
    kor('2', -1000, '1', { issue_date: '2026-12-18' })
    expect(await fee()).toMatchObject({ charged: 0, credited: 55, due: -55 })
    await issued('2')
    expect(await fee()).toMatchObject({ charged: 0, credited: 55, due: -55 })
  })
  it('faktura bez kursu jest pokazana, a nie policzona jako 0 грн', async () => {
    source('1', 1000, { currency: 'EUR' })
    expect(await fee()).toMatchObject({ due: 0, missingRate: 1, invoiceCount: 1 })
    await issued('1')
    expect(await fee()).toMatchObject({ due: 0, missingRate: 1 })
  })
})
