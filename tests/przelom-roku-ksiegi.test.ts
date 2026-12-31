import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

// Grudzień i styczeń w księgach: w którym roku jest przychód (PIT art. 14 ust. 1c i 1m, CIT art. 12 ust. 3a i 3j)

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/gl/db', () => ({ glClient: () => db }))
vi.mock('@/lib/assets/server', async orig => ({ ...(await orig<object>()), loadAssets: async () => ({ assets: [] }) }))

import { loadIncomeYear } from '@/lib/closing/income-year'
import { proposeEntries, validateEntry } from '@/lib/gl/auto'
import { openingEntry } from '@/lib/gl/closing'
import type { GlAccountRow, LedgerLine } from '@/lib/gl/ledger'
import { runMonthChecks } from '@/lib/gl/periods-server'
import { settlementItems } from '@/lib/gl/settlements'
import { MISTAKE_REASON } from '@/lib/invoicing/nip-fix'
import { buildKpirBook } from '@/lib/kpir/book'

const C = '00000000-0000-4000-8000-0000000000c1'
const base = {
  company_id: C,
  kind: 'VAT',
  status: 'issued',
  currency: 'UAH',
  buyer_name: 'Klient',
  buyer_nip: '5260250274',
}
const sale = (id: string, issue: string, sold: string, net: number, extra: object = {}) => ({
  ...base,
  id,
  number: id,
  issue_date: issue,
  sale_date: sold,
  net_total: net,
  net_pln: net,
  gross_total: net * 1.23,
  ...extra,
})
const correction = (reason: string) =>
  sale('K', '2027-01-04', '2026-12-10', -6_000, {
    kind: 'KOR',
    corrected_issue_date: '2026-12-10',
    correction_reason: reason,
  })
const imported = (id: string, issue: string, sold: string, net: number, invoice_type = 'Vat') => ({
  id,
  company_id: C,
  subject_type: 'Subject1',
  invoice_type,
  ksef_number: id,
  invoice_number: id,
  issue_date: issue,
  sale_date: sold,
  net_amount: net,
  net_pln: net,
  gross_pln: net * 1.23,
  currency: 'UAH',
  review_status: 'approved',
})

beforeEach(() => {
  db = new ChaosDb()
  db.tables.companies = [
    { id: C, name: 'Firma', vat_payer: true, legal_form: 'jdg', tax_form: 'liniowy', accounting_records: 'kpir' },
  ]
  db.tables.sales_invoices = [sale('F', '2026-12-10', '2026-12-10', 10_000)]
})

const book = async (year: number) => {
  const { rows } = await buildKpirBook(C, year)
  return rows.reduce((s, r) => s + r.k7, 0)
}
const cit = async (month: string) => {
  const { figures } = await loadIncomeYear(C, month, { vatPayer: true, ksefSale: true })
  return figures.reduce((s, f) => s + f.revenue, 0)
}
const both = async () => ({
  kpir: [await book(2026), await book(2027)],
  zaliczki: [await cit('2026-12'), await cit('2027-01')],
})
const years = (a: number, b: number) => ({ kpir: [a, b], zaliczki: [a, b] })

describe('korekta po Nowym Roku', () => {
  it('zwrot towaru zmniejsza przychód w roku korekty', async () => {
    db.tables.sales_invoices.push(correction('Zwrot części towaru'))
    expect(await both()).toEqual(years(10_000, -6_000))
  })
  it('korekta faktury wystawionej pomyłkowo wraca do roku faktury pierwotnej', async () => {
    db.tables.sales_invoices.push(correction(MISTAKE_REASON))
    expect(await both()).toEqual(years(4_000, 0))
  })
  it('data wpisana przez księgową ma pierwszeństwo i przenosi zapis między latami', async () => {
    db.tables.sales_invoices.push(correction('Inna przyczyna'))
    db.tables.kpir_overrides = [{ company_id: C, source_key: 'sale:K', ryczalt_revenue_date: '2026-12-10' }]
    expect(await both()).toEqual(years(4_000, 0))
    db.tables.kpir_overrides = [{ company_id: C, source_key: 'sale:K', ryczalt_revenue_date: '2027-01-04' }]
    db.tables.sales_invoices[1] = correction(MISTAKE_REASON)
    expect(await both()).toEqual(years(10_000, -6_000))
  })
  it('korekta błędu wystawiona długo po fakturze nie ginie z roku faktury', async () => {
    db.tables.sales_invoices.push({ ...correction(MISTAKE_REASON), issue_date: '2027-08-20' })
    expect([await book(2026), await book(2027)]).toEqual([4_000, 0])
  })
  it('ryczałt od 2027 r.: zwrot w 2027 r., korekta błędu w 2026 r.', async () => {
    db.tables.companies = [{ ...db.tables.companies[0], tax_form: 'ryczalt', ryczalt_rate: 8.5 }]
    db.tables.sales_invoices.push(correction('Zwrot części towaru'))
    expect([await book(2026), await book(2027)]).toEqual([10_000, -6_000])
    db.tables.sales_invoices[1] = correction(MISTAKE_REASON)
    expect([await book(2026), await book(2027)]).toEqual([4_000, 0])
  })
})

describe('sprzedaż z innego programu (KSeF)', () => {
  it('usługa z grudnia z fakturą ze stycznia jest przychodem grudnia, a nie ginie ani się nie dubluje', async () => {
    db.tables.ksef_imported_invoices = [imported('I', '2027-01-03', '2026-12-29', 5_000)]
    expect(await both()).toEqual(years(15_000, 0))
  })
  it('korekta z KSeF zostaje w roku korekty, dopóki księgowa jej nie przeniesie', async () => {
    db.tables.ksef_imported_invoices = [imported('I', '2027-01-03', '2026-12-29', -1_000, 'Kor')]
    expect(await both()).toEqual(years(10_000, -1_000))
    db.tables.kpir_overrides = [{ company_id: C, source_key: 'ksefs:I', ryczalt_revenue_date: '2026-12-29' }]
    expect(await both()).toEqual(years(9_000, 0))
  })
})

const account = (number: string, type: string, extra: object = {}) => ({
  id: number,
  company_id: C,
  number,
  name: number,
  type,
  settlement: false,
  pl_position: null,
  ...extra,
})
const accounts = [
  account('201', 'aktywno-pasywne', { settlement: true }),
  account('202', 'aktywno-pasywne', { settlement: true }),
  account('221', 'aktywno-pasywne'),
  account('222', 'aktywno-pasywne'),
  account('402', 'wynikowe', { pl_position: 'B.III' }),
  account('700', 'wynikowe', { pl_position: 'A.I' }),
] as unknown as GlAccountRow[]
const line = (account_number: string, side: 'Wn' | 'Ma', amount: number, doc: string | null = null): LedgerLine =>
  ({
    account_number,
    side,
    amount,
    booking_date: '2026-12-20',
    counterparty_nip: '5260250274',
    counterparty_name: 'Dostawca',
    settlement_doc: doc,
    due_date: null,
  }) as LedgerLine

describe('storno czerwone w rozrachunkach', () => {
  it('bilans otwarcia bilansuje się i nie pokazuje cofniętego zobowiązania', () => {
    const red = [
      line('402', 'Wn', 1_000),
      line('202', 'Ma', 1_000, 'FZ/1'),
      line('402', 'Wn', -1_000),
      line('202', 'Ma', -1_000, 'FZ/1'),
    ]
    expect(openingEntry(red, accounts, 2026)).toBeNull()
    const partial = openingEntry([...red, line('402', 'Wn', 300), line('202', 'Ma', 300, 'FZ/2')], accounts, 2026)!
    expect(validateEntry(partial)).toBeNull()
    expect(partial.lines.map(l => [l.account_number, l.side, l.amount, l.settlement_doc ?? null])).toEqual([
      ['202', 'Ma', 300, 'FZ/2'],
      ['820', 'Wn', 300, null],
    ])
  })
  it('cofnięta zapłata otwiera fakturę z powrotem, a storno bez pary przechodzi na drugą stronę', () => {
    const paid = [line('201', 'Wn', 500, 'FV/1'), line('201', 'Ma', 500, 'FV/1'), line('201', 'Ma', -500, 'FV/1')]
    expect(settlementItems(paid, '2026-12-31')).toMatchObject([
      { doc: 'FV/1', remaining: 500, direction: 1, payments: [] },
    ])
    const loose = [line('201', 'Wn', 500, 'FV/1'), line('201', 'Ma', 200), line('201', 'Ma', -200)]
    expect(settlementItems(loose, '2026-12-31')).toMatchObject([{ doc: 'FV/1', remaining: 500 }])
    expect(settlementItems([line('202', 'Ma', -80, 'FZ/3')], '2026-12-31')).toMatchObject([
      { doc: 'FZ/3', remaining: 80, direction: 1 },
    ])
  })
})

/** Zakup bez VAT z adnotacją o odwrotnym obciążeniu (P_18 = 1). */
const reverseChargeXml = `<?xml version="1.0" encoding="UTF-8"?><Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Naglowek><KodFormularza>FA</KodFormularza><WariantFormularza>3</WariantFormularza></Naglowek><Podmiot1><DaneIdentyfikacyjne><NIP>5260250274</NIP><Nazwa>Dostawca</Nazwa></DaneIdentyfikacyjne></Podmiot1><Fa><KodWaluty>UAH</KodWaluty><P_1>2026-12-05</P_1><P_2>FZ/1</P_2><P_13_10>1000.00</P_13_10><P_15>1000.00</P_15><Adnotacje><P_18>1</P_18></Adnotacje><RodzajFaktury>VAT</RodzajFaktury><FaWiersz><NrWierszaFa>1</NrWierszaFa><P_7>Usługa</P_7><P_11>1000.00</P_11><P_12>oo</P_12></FaWiersz></Fa></Faktura>`
const reverseCharge = (vat_deduction: string) => ({
  id: 'O',
  company_id: C,
  subject_type: 'Subject2',
  booking_type: 'cost',
  booking_date: '2026-12-05',
  issue_date: '2026-12-05',
  invoice_number: 'FZ/1',
  ksef_number: 'KSEF-O',
  origin: 'ksef',
  acquisition_date: '2026-12-05',
  seller_nip: '5260250274',
  seller_name: 'Dostawca',
  net_amount: 1_000,
  vat_amount: 0,
  gross_amount: 1_000,
  net_pln: 1_000,
  vat_pln: 0,
  currency: 'UAH',
  kpir_category: 'other_expenses',
  vat_deduction,
  xml_content: reverseChargeXml,
})
let entryNo = 0
/** Zaksięguj propozycje miesiąca tak, jak robi to przycisk „Dekretuj”. */
const post = async (month: string) => {
  for (const e of await proposeEntries(C, month))
    (db.tables.gl_entries ??= []).push({
      ...e,
      id: `E${++entryNo}`,
      company_id: C,
      year: Number(month.slice(0, 4)),
      entry_no: entryNo,
      status: 'posted',
      gl_lines: e.lines,
    })
}
const check = async (code: string) => (await runMonthChecks(C, '2026-12')).checks.find(c => c.code === code)

describe('kontrole przed zamknięciem grudnia', () => {
  beforeEach(() => {
    entryNo = 0
    db.tables.gl_accounts = accounts as unknown as Record<string, unknown>[]
    db.tables.sales_invoices[0] = {
      ...db.tables.sales_invoices[0],
      vat_total: 2_300,
      vat_breakdown: [{ code: '23', net: 10_000, vat: 2_300, gross: 12_300 }],
    }
  })
  it.each([
    ['100', 200, 1_000],
    ['50', 100, 1_100],
    ['0', 0, 1_200],
  ])('odwrotne obciążenie, odliczenie %s procent', async (share, input, cost) => {
    db.tables.ksef_imported_invoices = [reverseCharge(share)]
    const entry = (await proposeEntries(C, '2026-12')).find(e => e.source_key === 'ksefz:O')!
    const amount = (nr: string) => entry.lines.find(l => l.account_number === nr)?.amount ?? 0
    expect(validateEntry(entry)).toBeNull()
    expect([amount('222'), amount('221'), amount('402'), amount('202')]).toEqual([200, input, cost, 1_000])
    await post('2026-12')
    expect((await check('vat'))?.level).toBe('ok')
  })
  it('VAT zaksięgowany inaczej niż w rejestrze daje ostrzeżenie z kwotami', async () => {
    await post('2026-12')
    const entry = db.tables.gl_entries[0] as { gl_lines: { account_number: string; amount: number }[] }
    entry.gl_lines.find(l => l.account_number === '222')!.amount = 2_000
    expect(await check('vat')).toMatchObject({ level: 'warning', detail: expect.stringContaining('300,00') })
  })
  it('faktura anulowana po zaksięgowaniu: ostrzeżenie do czasu storna, także ze stycznia', async () => {
    await post('2026-12')
    expect(await check('orphans')).toBeUndefined()
    db.tables.sales_invoices[0].status = 'cancelled'
    expect(await check('orphans')).toMatchObject({ level: 'warning', refs: [expect.stringContaining('F')] })
    db.tables.gl_entries.push({
      id: 'S',
      company_id: C,
      year: 2027,
      booking_date: '2027-01-04',
      status: 'posted',
      reversal_of: 'E1',
      gl_lines: [],
    })
    expect(await check('orphans')).toBeUndefined()
  })
})
