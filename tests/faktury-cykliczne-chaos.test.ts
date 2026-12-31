/**
 * Audyt „Billing Chaos 360°” 22.12.2026: faktury cykliczne biura po awarii, z zerowym okresem i obok faktury ręcznej
 * (CH-B01–B03, macierz B01–B08, BIL-04, BIL-05). Prawdziwy kod cyklu, sum i wystawiania; atrapą jest tylko baza.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
/** Dokumenty klienta w miesiącu (liczniki). */
let docs: Record<string, number>
let measureFails = false
let programTime: Record<string, number> = {}
let pending: { month: string; minutes: number }[] = []

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/demo/guard', () => ({ demoCompanySet: vi.fn(async () => new Set()) }))
vi.mock('@/lib/modules/server', () => ({ companiesWithModuleDisabled: vi.fn(async () => new Set()) }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => false }))
vi.mock('@/lib/ksef/send-invoices', () => ({ sendInvoicesToKsef: vi.fn(async () => []) }))
vi.mock('@/lib/referral-program/server', () => ({
  referralDeductionsFor: vi.fn(async () => null),
  recordInvoiceLines: vi.fn(async () => undefined),
}))
vi.mock('@/lib/invoicing/payment-terms-server', () => ({ paymentRuleForBuyer: vi.fn(async () => null) }))
vi.mock('@/lib/invoicing/print-snapshot', () => ({ snapshotInvoicePrint: vi.fn(async () => undefined) }))
vi.mock('@/lib/invoicing/ksef-numbering', () => ({
  lastInSequence: vi.fn(async () => null),
  usedSeqFloor: vi.fn(async () => 0),
}))
vi.mock('@/lib/invoicing/number-series', () => ({
  numberingContext: vi.fn(async () => ({ main: { pattern: 'FV/{NR}', reset: 'monthly' }, correction: 'KOR/{NR}' })),
  resolveSeries: vi.fn(() => ({ pattern: 'FV/{NR}', reset: 'yearly', key: 'VAT' })),
}))
vi.mock('@/lib/events/outbox', () => ({ emitEvent: vi.fn(async () => ({ ok: true, errors: [] })) }))
vi.mock('@/lib/invoicing/service-measure', async () => {
  const { billingMonths } = await import('@/lib/invoicing/service-sources')
  return {
    measureForIssue: vi.fn(async (_c: string, date: string, freq: string, interval: number) => {
      if (measureFails) throw new Error('Liczniki dokumentów: brak połączenia')
      const months = billingMonths(date, freq, interval)
      return {
        months,
        measured: { documents: months.reduce((a, m) => a + (docs[m] ?? 0), 0), ...programTime },
        pending,
      }
    }),
  }
})

import { generateFromSchedule, runRecurringInvoices } from '@/lib/invoicing/recurring'
import { issueInvoice } from '@/lib/invoicing/invoice-service'
import { calcInvoice } from '@/lib/invoicing/calc'
import { overlappingSources } from '@/lib/invoicing/service-sources'
import { readFileSync } from 'node:fs'

const CLIENT_NIP = '5260250996'
const fixed = { name: 'Usługi księgowe za {okres}', quantity: 1, unit: 'usł.', unit_price: 500, vat_rate: '23' }
const perDoc = {
  name: 'Dokumenty ponad abonament – {okres}',
  quantity: 1,
  unit: 'szt.',
  unit_price: 10,
  vat_rate: '23',
  source: 'documents',
  included: 30,
}
const schedule = () => db.rows('recurring_invoices')[0]
const cyclic = () => db.rows('sales_invoices').filter(i => i.recurring_id === 'R')
const itemsOf = (id: unknown) => db.rows('sales_invoice_items').filter(i => i.invoice_id === id)
const run = () => generateFromSchedule({ ...schedule() } as never, undefined, '2027-01-01')
const cron = (today: string) => runRecurringInvoices(Date.now() + 20_000, today)
/** Faktura z przerwanego przebiegu jest starsza niż 10 minut. */
const ageInvoices = () =>
  db.rows('sales_invoices').forEach(i => (i.created_at = new Date(Date.now() - 3600_000).toISOString()))

beforeEach(() => {
  db = new ChaosDb()
  docs = { '2026-11': 40, '2026-12': 40 }
  measureFails = false
  programTime = {}
  pending = []
  db.unique('sales_invoices', ['recurring_id', 'recurring_run_date'], r => r.status !== 'cancelled')
  let n = 0
  db.defineRpc('next_invoice_number', () => ++n)
  db.rows('companies').push(
    { id: 'BIURO', name: 'Biuro Zefir', nip: '5252248484' },
    { id: 'KLIENT', name: 'Klient Wiatr', nip: CLIENT_NIP, city: 'Kraków' },
  )
  db.rows('recurring_invoices').push({
    id: 'R',
    company_id: 'BIURO',
    buyer_company_id: 'KLIENT',
    template_invoice_id: null,
    service_items: [fixed, perDoc],
    extra_items: [],
    active: true,
    next_run: '2026-12-01',
    anchor_day: 1,
    frequency: 'monthly',
    interval_count: 1,
    sale_date_mode: 'prev_month_end',
    payment_days: 14,
    auto_issue: true,
    auto_ksef: false,
    auto_email: false,
    generated_count: 0,
  })
})

const manual = (over: Record<string, unknown> = {}, name = 'Usługi księgowe za листопад 2026') => {
  db.rows('sales_invoices').push({
    id: 'RECZNA',
    company_id: 'BIURO',
    kind: 'VAT',
    status: 'issued',
    number: 'FV/77',
    buyer_nip: CLIENT_NIP,
    issue_date: '2026-11-30',
    sale_date: '2026-11-30',
    recurring_id: null,
    ...over,
  })
  db.rows('sales_invoice_items').push({ id: 'RI', invoice_id: 'RECZNA', name, is_before: false })
}

describe('CH-B01: przerwane wystawianie', () => {
  it('B01: normalny cykl → 1 wystawiona faktura, 2 pozycje, termin na 1 stycznia', async () => {
    const r = await run()
    expect(r.number).toBe('FV/1')
    expect(itemsOf(r.invoiceId)).toHaveLength(2)
    expect(cyclic()[0]).toMatchObject({ status: 'issued', net_total: 600, gross_total: 738 })
    expect(schedule().next_run).toBe('2027-01-01')
  })

  it.each([
    ['B02: awaria po nagłówku', 2],
    ['B03: zapisana tylko część pozycji', 1],
  ])('%s → ponowienie odtwarza komplet pozycji i wystawia jedną fakturę', async (_n, lost) => {
    schedule().auto_issue = false
    await run()
    const id = cyclic()[0].id
    // stan po przerwanym procesie: nagłówek jest, pozycji brakuje, termin nieprzesunięty
    db.tables.sales_invoice_items = db.rows('sales_invoice_items').slice(lost)
    Object.assign(schedule(), { next_run: '2026-12-01', generated_count: 0, auto_issue: true })
    ageInvoices()
    const r = await run()
    expect(r).toMatchObject({ invoiceId: id, number: 'FV/1' })
    expect(itemsOf(id)).toHaveLength(2)
    expect(cyclic()).toHaveLength(1)
    expect(schedule()).toMatchObject({ next_run: '2027-01-01', generated_count: 1 })
  })

  it('B04: błąd zapisu pozycji → bez nagłówka-sieroty, ponowienie daje jedną pełną fakturę', async () => {
    let broken = true
    db.failWhen(o => broken && o.table === 'sales_invoice_items' && o.op === 'insert')
    expect((await run()).invoiceId).toBeUndefined()
    expect(cyclic()).toHaveLength(0)
    expect(schedule().next_run).toBe('2026-12-01')
    broken = false
    await run()
    expect(cyclic()).toHaveLength(1)
    expect(itemsOf(cyclic()[0].id)).toHaveLength(2)
  })

  it('nieudane wystawienie nie przesuwa terminu; po naprawie ta sama faktura dostaje numer', async () => {
    db.rows('companies')[0].nip = null
    const r = await run()
    expect(r.error).toMatch(/код/i)
    expect(cyclic()[0].status).toBe('draft')
    expect(schedule()).toMatchObject({ next_run: '2026-12-01', generated_count: 0 })
    expect(schedule().last_error).toMatch(/код/i)
    db.rows('companies')[0].nip = '5252248484'
    ageInvoices()
    expect((await run()).number).toBe('FV/1')
    expect(cyclic()).toHaveLength(1)
    expect(schedule().next_run).toBe('2027-01-01')
  })

  it('pozycja jednorazowa dopisana po powstaniu szkicu nie ginie przy dokończeniu', async () => {
    const extra = { name: 'Zaświadczenie', quantity: 1, unit: 'szt.', unit_price: 50, vat_rate: '23' }
    schedule().extra_items = [extra]
    db.rows('companies')[0].nip = null
    await run()
    schedule().extra_items = [extra, { ...extra, name: 'Nowa po szkicu' }]
    db.rows('companies')[0].nip = '5252248484'
    ageInvoices()
    await run()
    expect(schedule().extra_items).toEqual([{ ...extra, name: 'Nowa po szkicu' }])
  })

  it('B07: ten sam termin ponowiony → nadal jedna faktura', async () => {
    const stale = { ...schedule() }
    await generateFromSchedule(stale as never)
    await generateFromSchedule(stale as never)
    expect(cyclic()).toHaveLength(1)
    expect(schedule().next_run).toBe('2027-01-01')
  })
})

describe('B08: bez pozycji i zgodnych sum nie ma numeru', () => {
  const draft = { id: 'D', company_id: 'BIURO', kind: 'VAT', status: 'draft', issue_date: '2026-12-01', number: null }
  const row = { invoice_id: 'D', is_before: false, name: 'Usługa', quantity: 1, unit_price: 700, net: 700, gross: 861 }
  beforeEach(() => void db.rows('sales_invoices').push({ ...draft, net_total: 700, gross_total: 861 }))
  const state = () => db.rows('sales_invoices').find(i => i.id === 'D')!

  it('0 pozycji → odmowa, licznik numerów nieruszony', async () => {
    expect(await issueInvoice('D')).toHaveProperty('error')
    expect(state()).toMatchObject({ status: 'draft', number: null })
    expect(db.log.some(o => o.table === 'next_invoice_number')).toBe(false)
  })
  it('suma pozycji inna niż na fakturze → odmowa', async () => {
    db.rows('sales_invoice_items').push({ ...row, net: 300, gross: 369 })
    expect(await issueInvoice('D')).toHaveProperty('error')
    expect(state().status).toBe('draft')
  })
  it('błąd odczytu pozycji → odmowa zamiast wystawienia w ciemno', async () => {
    db.rows('sales_invoice_items').push(row)
    db.failWhen(o => o.table === 'sales_invoice_items' && o.op === 'select')
    expect(await issueInvoice('D')).toHaveProperty('error')
    expect(state().status).toBe('draft')
  })
  it('komplet → wystawiona', async () => {
    db.rows('sales_invoice_items').push(row)
    expect(await issueInvoice('D')).toEqual({ number: 'FV/1' })
  })
})

describe('CH-B02: zerowy okres', () => {
  const periods = () =>
    db
      .rows('recurring_invoice_periods')
      .map(p => [p.run_date, p.status] as [string, string])
      .sort()
  beforeEach(() => {
    schedule().service_items = [perDoc]
    docs = { '2026-11': 10, '2026-12': 50, '2027-01': 5 }
  })

  it('B05: XI 10, XII 50, I 5 dokumentów → pominięty, 200 zł, pominięty', async () => {
    expect(await cron('2026-12-01')).toMatchObject({ created: 0, errors: 0 })
    expect(schedule()).toMatchObject({ next_run: '2027-01-01', generated_count: 0, last_error: null })
    expect(await cron('2027-01-01')).toMatchObject({ created: 1, errors: 0 })
    expect(cyclic()).toHaveLength(1)
    expect(cyclic()[0]).toMatchObject({ net_total: 200, sale_date: '2026-12-31', issue_date: '2027-01-01' })
    await cron('2027-02-01')
    expect(cyclic()).toHaveLength(1)
    expect(schedule().next_run).toBe('2027-03-01')
    expect(periods()).toEqual([
      ['2026-12-01', 'skipped_zero'],
      ['2027-01-01', 'invoiced'],
      ['2027-02-01', 'skipped_zero'],
    ])
  })

  it('opóźniony przebieg nadrabia kolejne okresy z ich datami', async () => {
    await cron('2027-02-03')
    expect(cyclic().map(i => i.issue_date)).toEqual(['2027-01-01'])
    expect(schedule().next_run).toBe('2027-03-01')
  })

  it('awaria pomiaru to nie zero: termin stoi, błąd widoczny', async () => {
    measureFails = true
    expect(await cron('2026-12-01')).toMatchObject({ created: 0, errors: 1 })
    expect(schedule().next_run).toBe('2026-12-01')
    expect(schedule().last_error).toMatch(/Liczniki/)
    expect(db.rows('recurring_invoice_periods')).toHaveLength(0)
  })

  it('nieudany zapis pominięcia → termin stoi; ponowienie pomija raz', async () => {
    let broken = true
    db.failWhen(o => broken && o.table === 'recurring_invoice_periods')
    await cron('2026-12-01')
    expect(schedule().next_run).toBe('2026-12-01')
    broken = false
    await cron('2026-12-01')
    expect(schedule().next_run).toBe('2027-01-01')
    expect(periods()).toHaveLength(1)
  })
})

describe('„Utwórz teraz” przed końcem okresu', () => {
  const runOn = (today: string) => generateFromSchedule({ ...schedule() } as never, undefined, today)
  beforeEach(() => void (schedule().next_run = '2027-01-15'))

  it.each([10, 40])('grudzień trwa, %i dokumentów do dziś → odmowa, termin i harmonogram bez zmian', async n => {
    docs = { '2026-12': n }
    const before = { ...schedule() }
    expect((await runOn('2026-12-31')).error).toMatch(/грудень 2026 jeszcze się nie skończył/)
    expect(cyclic()).toHaveLength(0)
    expect(schedule()).toEqual(before)
  })
  it('grudzień skończony, termin dopiero 15 stycznia → faktura powstaje', async () => {
    expect((await runOn('2027-01-02')).number).toBe('FV/1')
  })
  it('same stałe kwoty → można wystawić wcześniej', async () => {
    schedule().service_items = [fixed]
    expect((await runOn('2026-12-22')).number).toBe('FV/1')
  })
  it('kwartał: trwa ostatni miesiąc → odmowa', async () => {
    Object.assign(schedule(), { frequency: 'quarterly', next_run: '2027-01-01' })
    expect((await runOn('2026-12-22')).error).toMatch(/Za wcześnie/)
  })
})

describe('CH-B03: faktura ręczna i cykliczna za ten sam okres', () => {
  it('B06: ta sama usługa i okres → jawny konflikt, bez drugiej faktury i bez przesunięcia', async () => {
    manual()
    const r = await run()
    expect(r.error).toMatch(/FV\/77/)
    expect(r.conflict?.invoices.map(i => i.id)).toEqual(['RECZNA'])
    expect(cyclic()).toHaveLength(0)
    expect(schedule().next_run).toBe('2026-12-01')
    expect(db.rows('recurring_invoice_periods')[0]).toMatchObject({ status: 'conflict', run_date: '2026-12-01' })
  })

  it('powiązana z rozliczeniem okresu, choć nazwa pozycji inna → konflikt', async () => {
    manual({ service_client_id: 'KLIENT', service_months: ['2026-11'] }, 'Obsługa według umowy')
    expect((await run()).conflict).toBeTruthy()
  })

  it.each([
    ['inna usługa', {}, 'Szkolenie z KSeF'],
    ['inny okres', { service_client_id: 'KLIENT', service_months: ['2026-10'] }, 'Usługi księgowe za жовтень 2026'],
    ['anulowana', { status: 'cancelled' }, 'Usługi księgowe za листопад 2026'],
    ['korekta', { kind: 'KOR' }, 'Usługi księgowe za листопад 2026'],
    ['inny nabywca', { buyer_nip: '7010001454' }, 'Usługi księgowe za листопад 2026'],
  ])('%s → faktura cykliczna powstaje normalnie', async (_n, over, name) => {
    manual(over, name)
    expect((await run()).number).toBe('FV/1')
  })

  it('faktura ręczna zapisana między sprawdzeniem a zapisem cyklicznej → ten sam konflikt (migracja 494)', async () => {
    let raced = false
    const trigger = (o: { table: string; op: string; payload: unknown }) => {
      const row = [o.payload].flat()[0] as { recurring_id?: string; service_separate?: boolean } | null
      if (o.table !== 'sales_invoices' || o.op !== 'insert' || !row?.recurring_id || row.service_separate) return null
      if (!raced) manual({ service_client_id: 'KLIENT', service_months: ['2026-11'] })
      raced = true
      return { code: '23P01', message: 'service_period_taken: FV/77' }
    }
    db.failWhen(trigger)
    const r = await run()
    expect(r.conflict?.invoices.map(i => i.id)).toEqual(['RECZNA'])
    expect(cyclic()).toHaveLength(0)
    expect(schedule().next_run).toBe('2026-12-01')
    const again = await generateFromSchedule({ ...schedule() } as never, 'separate', '2027-01-01')
    expect(again.number).toBe('FV/1')
    expect(cyclic()[0].service_separate).toBe(true)
  })

  it('decyzja „osobna usługa” → wystawia i przesuwa', async () => {
    manual()
    await run()
    const r = await generateFromSchedule({ ...schedule() } as never, 'separate')
    expect(r.number).toBe('FV/1')
    expect(schedule().next_run).toBe('2027-01-01')
  })

  it('decyzja „okres już rozliczony” → bez faktury, przesuwa termin', async () => {
    manual()
    await run()
    const r = await generateFromSchedule({ ...schedule() } as never, 'skip')
    expect(r.skipped).toBe(true)
    expect(cyclic()).toHaveLength(0)
    expect(schedule()).toMatchObject({ next_run: '2027-01-01', generated_count: 0, last_error: null })
    expect(db.rows('recurring_invoice_periods')[0].status).toBe('covered')
  })

  it('błąd odczytu faktur → nie wystawia w ciemno', async () => {
    db.failWhen(o => o.table === 'sales_invoices' && o.op === 'select')
    expect((await run()).error).toBeTruthy()
    expect(cyclic()).toHaveLength(0)
  })
})

describe('BIL-03: faktura ręczna z cennika biura jest od netto', () => {
  it('500 + 200 + 210 + 80 = 990 netto → 1217,70 brutto (od brutto wyszłoby 804,88 netto)', () => {
    const items = [500, 200, 210, 80].map(unit_price => ({ quantity: 1, unit_price, vat_rate: '23' }))
    expect(calcInvoice(items, 'net')).toMatchObject({ net_total: 990, gross_total: 1217.7 })
    expect(calcInvoice(items, 'gross').net_total).toBe(804.88)
  })
  it('edytor po wczytaniu cennika bierze tryb cen z cennika i nie nadpisuje go ustawieniem firmy', () => {
    const src = readFileSync('components/invoicing/editor/use-invoice-editor.tsx', 'utf8')
    const block = src.slice(src.indexOf('/api/office/invoicing/draft'), src.indexOf('const days = copyDays'))
    // Tryb cen podaje cennik (domyślnie netto), a nie ustawienie firmy
    expect(block).toMatch(/calc_from: d\.price_mode/)
    expect(readFileSync('app/api/office/invoicing/draft/route.ts', 'utf8')).toMatch(
      /price_mode: schedule\?\.service_price_mode === 'gross' \? 'gross' : 'net'/,
    )
    expect(block).toMatch(/keepCalcFrom = true/)
  })
})

describe('BIL-05: limit pakietu a częstotliwość', () => {
  it('kwartalnie: limit 30 na miesiąc × 3 miesiące, 150 dokumentów → 60 ponad limit', async () => {
    Object.assign(schedule(), { frequency: 'quarterly', next_run: '2027-01-01', service_items: [perDoc] })
    docs = { '2026-10': 50, '2026-11': 50, '2026-12': 50 }
    await run()
    expect(cyclic()[0].net_total).toBe(600)
  })
  it('ostrzega przed pozycjami liczącymi to samo', () => {
    expect(overlappingSources([{ source: 'documents' }, { source: 'sales' }])).toEqual(['Faktury sprzedaży'])
    expect(overlappingSources([{ source: 'meetings' }, { source: 'meetings' }])).toEqual(['Spotkania (h)'])
    expect(overlappingSources([{ source: 'documents' }, { source: 'employees' }, {}])).toEqual([])
  })
  it('co tydzień z licznikiem miesięcznym → odmowa zamiast czterech opłat za ten sam miesiąc', async () => {
    schedule().frequency = 'weekly'
    expect((await run()).error).toMatch(/tydzień/)
    expect(cyclic()).toHaveLength(0)
  })
})

describe('BIL-06: pozycja „Czas w programie”', () => {
  const program = {
    ...perDoc,
    name: 'Praca biura w programie – {okres}',
    unit_price: 100,
    source: 'program_time',
    included: 0,
  }

  it('niezatwierdzony czas zatrzymuje fakturę i termin; po zatwierdzeniu powstaje z godzinami', async () => {
    schedule().service_items = [fixed, program]
    pending = [{ month: '2026-11', minutes: 200 }]
    expect((await run()).error).toContain('czeka na zatwierdzenie: листопад 2026 (3 h 20 min)')
    expect(cyclic()).toHaveLength(0)
    expect(schedule().next_run).toBe('2026-12-01')

    pending = []
    programTime = { program_time: 3.5 }
    await run()
    expect(itemsOf(cyclic()[0].id).map(i => [i.name, Number(i.quantity)])).toContainEqual([
      'Praca biura w programie – листопад 2026',
      3.5,
    ])
    expect(schedule().next_run).toBe('2027-01-01')
  })

  it('bez tej pozycji w cenniku niezatwierdzony czas niczego nie blokuje', async () => {
    pending = [{ month: '2026-11', minutes: 200 }]
    await run()
    expect(cyclic()).toHaveLength(1)
  })
})
