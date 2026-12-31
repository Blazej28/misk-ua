/**
 * Specyfikacja faktury biura (PRODUCT OMEGA 360, sekcja 3D). Prawdziwe liczniki, czas, cykl faktur i zapis;
 * atrapą jest tylko baza. Przykład akceptacyjny: 500 + 20×10 + 1,75 h×120 + 1 h×80 = 990 netto, 1217,70 brutto.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
let docs: Record<string, number>

vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/demo/guard', () => ({ demoCompanySet: vi.fn(async () => new Set()) }))
vi.mock('@/lib/modules/server', () => ({ companiesWithModuleDisabled: vi.fn(async () => new Set()) }))
vi.mock('@/lib/email/send', () => ({ emailConfigured: () => true }))
const ksef = vi.hoisted(() => vi.fn(async () => []))
vi.mock('@/lib/ksef/send-invoices', () => ({ sendInvoicesToKsef: ksef }))
vi.mock('@/lib/referral-program/server', () => ({
  referralDeductionsFor: vi.fn(async () => null),
  recordInvoiceLines: vi.fn(async () => undefined),
}))
vi.mock('@/lib/invoicing/payment-terms-server', () => ({ paymentRuleForBuyer: vi.fn(async () => null) }))

import { billingSpecView, createDraftFromSpec, runForMonth } from '@/lib/office/billing-spec-server'
import { buildBillingSpec, replayDifferences, type BillingSpec, type SpecInput } from '@/lib/office/billing-spec-core'
import { runRecurringInvoices } from '@/lib/invoicing/recurring'

const pakiet = { name: 'Usługi księgowe za {okres}', quantity: 1, unit: 'usł.', unit_price: 500, vat_rate: '23' }
const zmienna = (source: string, unit_price: number, unit: string, included = 0) => ({
  name: `${source} – {okres}`,
  quantity: 1,
  unit,
  unit_price,
  vat_rate: '23',
  source,
  included,
})
const cennik = [
  pakiet,
  zmienna('documents', 10, 'szt.', 30),
  zmienna('extra_time', 120, 'godz.'),
  zmienna('meetings', 80, 'godz.'),
]
const schedule = () => db.rows('recurring_invoices')[0]
const invoices = () => db.rows('sales_invoices')
const specs = () => db.rows('office_invoice_specs') as unknown as { snapshot: BillingSpec; invoice_id: string }[]

/** Jak wyzwalacz z migracji 490: zmiana cennika = nowa wersja. */
const setPrices = (items: unknown[], mode = 'net') => {
  Object.assign(schedule(), { service_items: items, service_price_mode: mode })
  const version = db.rows('office_price_versions').length + 1
  db.rows('office_price_versions').push({
    recurring_id: 'R',
    version,
    price_mode: mode,
    items: structuredClone(items),
    created_at: `2026-11-0${version}T10:00:00Z`,
  })
}
const view = (month = '2026-11') => billingSpecView('BIURO', 'KLIENT', { month })
const create = (hash: string, month = '2026-11', decision?: 'skip' | 'separate') =>
  createDraftFromSpec('BIURO', 'KLIENT', { service: 'R', month, hash, userId: 'OSOBA', decision })

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-22T10:00:00Z'), toFake: ['Date'] })
  ksef.mockClear()
  db = new ChaosDb()
  docs = { '2026-11': 50 }
  db.unique('sales_invoices', ['recurring_id', 'recurring_run_date'], r => r.status !== 'cancelled')
  db.defineRpc('office_document_counters', a => {
    const n = docs[String(a.d_from).slice(0, 7)] ?? 0
    return [
      { company_id: 'KLIENT', counter: 'sales', n: Math.min(n, 12) },
      { company_id: 'KLIENT', counter: 'purchases', n: Math.max(0, n - 12) },
    ]
  })
  db.rows('companies').push(
    { id: 'BIURO', name: 'Biuro Zefir', nip: '5252248481' },
    { id: 'KLIENT', name: 'Klient Wiatr', nip: '5260250995', city: 'Kraków' },
  )
  const wpis = (id: string, minutes: number, source: string) => ({
    id,
    user_id: 'OSOBA',
    company_id: 'KLIENT',
    office_key: 'BIURO',
    work_date: '2026-11-12',
    minutes,
    source,
    note: 'rozmowa',
  })
  db.rows('office_time_entries').push(wpis('a', 50, 'phone'), wpis('b', 45, 'manual'), wpis('c', 60, 'meeting'))
  db.rows('recurring_invoices').push({
    id: 'R',
    name: 'Obsługa',
    company_id: 'BIURO',
    buyer_company_id: 'KLIENT',
    template_invoice_id: null,
    extra_items: [],
    active: true,
    next_run: '2026-12-01',
    anchor_day: 1,
    frequency: 'monthly',
    interval_count: 1,
    sale_date_mode: 'prev_month_end',
    payment_days: 14,
    auto_issue: true,
    auto_ksef: true,
    auto_email: true,
    generated_count: 0,
  })
  setPrices(cennik)
})

describe('przykład akceptacyjny', () => {
  it('990,00 netto, 227,70 VAT, 1217,70 brutto z dowodami przy pozycjach', async () => {
    const v = await view()
    expect(v.spec!.totals).toMatchObject({ net: 990, vat: 227.7, gross: 1217.7 })
    expect(v.spec!.lines.map(l => [l.kind, l.quantity, l.net])).toEqual([
      ['package', 1, 500],
      ['overage', 20, 200],
      ['time', 1.75, 210],
      ['meeting', 1, 80],
    ])
    expect(v.spec!.lines[1]).toMatchObject({ measured: 50, included: 30, name: 'documents – листопад 2026' })
    expect(v.spec!.evidence!.counters!['2026-11']).toMatchObject({ sales: 12, purchases: 38 })
    expect(v.spec!.evidence!.time!.map(t => [t.kind, t.minutes])).toEqual([
      ['extra', 50],
      ['extra', 45],
      ['meeting', 60],
    ])
    expect(v.spec!.price).toMatchObject({ version: 1, mode: 'net' })
    expect(v).toMatchObject({ origin: 'preview', blocked: null, conflict: null, invoice: null })
  })

  it('szkic ma te same kwoty i pozycje; nic nie jest wystawione ani wysłane, choć harmonogram ma automat', async () => {
    const v = await view()
    const r = await create(v.hash!)
    expect(invoices()).toHaveLength(1)
    expect(invoices()[0]).toMatchObject({
      id: r.invoiceId,
      status: 'draft',
      net_total: 990,
      vat_total: 227.7,
      gross_total: 1217.7,
      recurring_run_date: '2026-12-01',
      service_months: ['2026-11'],
    })
    expect(db.rows('sales_invoice_items')).toHaveLength(4)
    expect(ksef).not.toHaveBeenCalled()
    expect(schedule().next_run).toBe('2027-01-01')
    expect(schedule().auto_issue).toBe(true)

    const after = await view()
    expect(after).toMatchObject({ origin: 'saved', replay_ok: true, invoice_differs: false, hash: null })
    expect(after.history).toHaveLength(1)
  })
})

describe('jedno zobowiązanie i okres = jedna faktura', () => {
  it('ponowienie po utraconej odpowiedzi zwraca tę samą fakturę', async () => {
    const { hash } = await view()
    const first = await create(hash!)
    const again = await create(hash!)
    expect(again).toMatchObject({ invoiceId: first.invoiceId, existing: true })
    expect(invoices()).toHaveLength(1)
  })

  it('20 równoległych prób tworzy jedną fakturę', async () => {
    const { hash } = await view()
    const all = await Promise.all(Array.from({ length: 20 }, () => create(hash!)))
    expect(invoices()).toHaveLength(1)
    expect(new Set(all.map(r => r.invoiceId).filter(Boolean))).toEqual(new Set([invoices()[0].id]))
    expect(specs()).toHaveLength(1)
    expect(schedule().generated_count).toBe(1)
  })

  it('automat nie dokłada drugiej faktury za okres ze szkicem ze specyfikacji', async () => {
    await create((await view()).hash!)
    await runRecurringInvoices(Date.now() + 20_000, '2026-12-22')
    expect(invoices()).toHaveLength(1)
    expect(invoices()[0].status).toBe('draft')
  })

  it('inna faktura za ten okres to pytanie, a nie drugi szkic', async () => {
    invoices().push({
      id: 'RECZNA',
      company_id: 'BIURO',
      kind: 'VAT',
      status: 'issued',
      number: 'FV/7',
      buyer_nip: '5260250995',
      issue_date: '2026-12-02',
      service_client_id: 'KLIENT',
      service_months: ['2026-11'],
    })
    const v = await view()
    expect(v.conflict!.invoices[0].id).toBe('RECZNA')
    expect((await create(v.hash!)).conflict).toBeTruthy()
    expect(invoices()).toHaveLength(1)
    expect(schedule().last_error).toBeFalsy()
    expect((await create(v.hash!, '2026-11', 'separate')).invoiceId).toBeTruthy()
    expect(invoices()).toHaveLength(2)
  })
})

describe('odtwarzalna historia', () => {
  it('po zmianie cennika stara specyfikacja zostaje z wersją 1 i tymi samymi kwotami', async () => {
    await create((await view()).hash!)
    setPrices([{ ...pakiet, unit_price: 900 }, ...cennik.slice(1)])
    docs['2026-11'] = 99
    db.rows('office_time_entries').length = 0
    const v = await view()
    expect(v.origin).toBe('saved')
    expect(v.spec!.price.version).toBe(1)
    expect(v.spec!.totals.gross).toBe(1217.7)
    expect(v.replay_ok).toBe(true)
    expect(v.price_versions.map(p => p.version)).toEqual([2, 1])
  })

  it('korekta i korekta korekty są przy fakturze, anulowana nie; specyfikacja się nie zmienia', async () => {
    const { invoiceId } = await create((await view()).hash!)
    const kor = (id: string, corrected_invoice_id: string, status: string) => ({
      id,
      company_id: 'BIURO',
      kind: 'KOR',
      status,
      corrected_invoice_id,
      net_total: -100,
      gross_total: -123,
    })
    invoices().push(kor('K1', invoiceId!, 'issued'), kor('K2', 'K1', 'draft'), kor('K3', invoiceId!, 'cancelled'))
    const v = await view()
    expect(v.invoice!.id).toBe(invoiceId)
    expect(v.corrections.map(c => c.id)).toEqual(['K1', 'K2'])
    expect(v.spec!.totals).toMatchObject({ net: 990, gross: 1217.7 })
    expect(v.invoice_differs).toBe(false)
  })

  it('zmiana danych po podglądzie wstrzymuje szkic do ponownego sprawdzenia', async () => {
    const { hash } = await view()
    docs['2026-11'] = 51
    expect(await create(hash!)).toMatchObject({ changed: true })
    expect(invoices()).toHaveLength(0)
    expect(schedule()).toMatchObject({ next_run: '2026-12-01' })
    expect(schedule().last_error).toBeFalsy()
  })

  it('brak zapisu specyfikacji = brak faktury i terminu dalej', async () => {
    const { hash } = await view()
    db.failWhen(o => o.table === 'office_invoice_specs' && o.op === 'insert')
    expect((await create(hash!)).error).toContain('Nie zapisano specyfikacji')
    expect(invoices()).toHaveLength(0)
    expect(schedule().next_run).toBe('2026-12-01')
  })

  it('pozycje jednorazowe z usuniętego szkicu wracają przy ponownym tworzeniu', async () => {
    schedule().extra_items = [{ name: 'Wyjazd', quantity: 1, unit: 'usł.', unit_price: 50, vat_rate: '23' }]
    const first = await create((await view()).hash!)
    expect(schedule().extra_items).toEqual([])
    db.tables.sales_invoices = invoices().filter(i => i.id !== first.invoiceId)
    schedule().extra_items = [{ name: 'Na grudzień', quantity: 1, unit: 'usł.', unit_price: 5, vat_rate: '23' }]
    const v = await view()
    expect(v.spec!.totals.net).toBe(1040)
    expect((await create(v.hash!)).invoiceId).toBeTruthy()
    expect((schedule().extra_items as unknown[]).length).toBe(1)
    expect(schedule().next_run).toBe('2027-01-01')
  })
})

describe('ceny i zgoda na rozliczanie czasu', () => {
  it('cennik BRUTTO: 990 brutto zostaje 990 brutto na specyfikacji i na fakturze', async () => {
    setPrices(cennik, 'gross')
    const v = await view()
    expect(v.spec!.totals).toMatchObject({ net: 804.88, vat: 185.12, gross: 990 })
    await create(v.hash!)
    expect(invoices()[0]).toMatchObject({ calc_from: 'gross', gross_total: 990, net_total: 804.88 })
  })

  it('bez stawki w cenniku godziny są pokazane, ale nie na fakturze', async () => {
    setPrices([pakiet])
    const v = await view()
    expect(v.spec!.totals.net).toBe(500)
    expect(v.not_billed.map(n => [n.source, n.hours])).toEqual([
      ['extra_time', 1.75],
      ['meetings', 1],
    ])
  })

  it('niezatwierdzony czas z licznika wstrzymuje szkic, zatwierdzony wchodzi z dowodem', async () => {
    setPrices([pakiet, zmienna('program_time', 100, 'godz.')])
    db.rows('office_time_auto').push({
      user_id: 'OSOBA',
      company_id: 'KLIENT',
      office_key: 'BIURO',
      work_date: '2026-11-10',
      seconds: 12000,
    })
    const v = await view()
    expect(v.pending).toEqual([{ month: '2026-11', minutes: 200 }])
    expect((await create(v.hash!)).error).toContain('czeka na zatwierdzenie')
    db.rows('office_time_approvals').push({
      office_id: 'BIURO',
      company_id: 'KLIENT',
      month: '2026-11',
      minutes: 180,
      tracked_minutes: 200,
      approved_at: '2026-12-02T10:00:00Z',
    })
    const ok = await view()
    expect(ok.spec!.lines[1]).toMatchObject({ kind: 'time', quantity: 3, net: 300 })
    expect(ok.spec!.evidence!.approvals).toEqual([
      { month: '2026-11', minutes: 180, tracked_minutes: 200, approved_at: '2026-12-02T10:00:00Z' },
    ])
  })
})

describe('okresy', () => {
  it('trwający miesiąc jest podglądem bez szkicu, a przyszły czeka na wcześniejszy', async () => {
    expect((await view('2026-12')).blocked).toBe('early')
    expect((await create('x', '2027-02')).error).toContain('wcześniejszy okres')
  })

  it('usługa kwartalna: trzy miesiące, limit razy trzy, termin wyliczony także wstecz', async () => {
    Object.assign(schedule(), { frequency: 'quarterly', next_run: '2027-01-01' })
    expect(runForMonth(schedule() as never, '2026-08')).toBe('2026-10-01')
    const v = await view('2026-11')
    expect(v.months).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(v.spec!.lines[1]).toMatchObject({ measured: 50, included: 90, quantity: 0, net: 0 })
  })
})

it('odtworzenie wykrywa zapisane kwoty niezgodne z cennikiem i ilościami', () => {
  const input: SpecInput = {
    service: 'x',
    run_date: '2026-12-01',
    sale_date: '2026-11-30',
    period: 'листопад 2026',
    months: ['2026-11'],
    price: { version: 1, since: null, mode: 'net', items: [pakiet] },
    measured: {},
    extras: [],
  }
  const spec = JSON.parse(JSON.stringify(buildBillingSpec(input))) as BillingSpec
  expect(replayDifferences(spec)).toEqual([])
  spec.totals.net = 501
  expect(replayDifferences(spec)).toHaveLength(1)
})
