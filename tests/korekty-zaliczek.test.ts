import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'
import { FIXTURES, xsdErrors } from './helpers/xsd'

// Korekty faktur zaliczkowych (KOR_ZAL) i końcowych (KOR_ROZ): kwoty policzone ręcznie, plik wg oficjalnego XSD FA(3)

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/auth/company-access', () => ({ requireCompanyAccess: async () => ({ error: true }) }))

import { issueWithAdvances } from '@/lib/invoicing/advance-lock'
import { amountBeforeCorrection } from '@/lib/invoicing/advances-core'
import { prepareInvoiceInput } from '@/lib/invoicing/classification-server'
import { buildFa3Xml, type Fa3Invoice, type Fa3Item } from '@/lib/invoicing/fa3-xml'
import { buildInvoice, resolveAdvances, type InvoiceInput } from '@/lib/invoicing/invoice-service'

const C = 'C'
const XSD = join(FIXTURES, 'fa3', 'fa_3.xsd')
const br = (net: number) => [{ rate: '23', group: '1', net, vat: net * 0.23, gross: net * 1.23 }]
const row = (id: string, kind: string, net: number, extra: object = {}) => ({
  id,
  company_id: C,
  kind,
  status: 'issued',
  number: `FV/${id}`,
  issue_date: '2026-12-10',
  sale_date: '2026-12-10',
  created_at: '2026-12-10T10:00:00Z',
  currency: 'UAH',
  net_total: net,
  vat_total: net * 0.23,
  gross_total: net * 1.23,
  vat_breakdown: br(net),
  ksef_number: null,
  ...extra,
})
const line = (invoice_id: string, price: number) => ({
  invoice_id,
  is_before: false,
  position: 1,
  name: 'Maszyna',
  unit: 'szt.',
  quantity: 1,
  unit_price: price,
  vat_rate: '23',
})
const input = (corrected: string, price: number, extra: Partial<InvoiceInput> = {}): InvoiceInput => ({
  company_id: C,
  kind: 'KOR',
  corrected_invoice_id: corrected,
  correction_reason: 'Zmiana umowy',
  issue_date: '2026-12-22',
  buyer_id_type: 'NIP',
  buyer_nip: '5252248484',
  buyer_name: 'Nabywca SA',
  buyer_address: 'ul. B 2',
  buyer_city: 'Kraków',
  items: [{ name: 'Maszyna', quantity: price ? 1 : 0, unit_price: price || 10_000, vat_rate: '23' }],
  ...extra,
})
async function build(i: InvoiceInput) {
  const p = await prepareInvoiceInput(i, { userId: 'U' })
  if (p.error) return { error: p.error }
  const b = buildInvoice(p.input, true)
  return 'errors' in b ? { error: b.errors[0] } : b
}
const xmlOf = (b: { row: Record<string, unknown>; items: Record<string, unknown>[] }) =>
  buildFa3Xml(
    {
      ...b.row,
      number: 'KOR/1',
      corrected_number: 'FV/Z',
      corrected_issue_date: '2026-12-10',
      seller: { nip: '5260250271', name: 'Sprzedawca', address: 'ul. A 1', city: 'Warszawa' },
    } as unknown as Fa3Invoice,
    b.items as unknown as Fa3Item[],
  )
const ok = <T extends object>(b: T | { error: string }) => {
  if ('error' in b) throw new Error(String(b.error))
  return b as Exclude<T, { error: string }>
}

beforeEach(() => {
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
  db = new ChaosDb()
  // Zamówienie 10 000 netto, zaliczka 4 000 netto (4 920 brutto)
  db.tables.sales_invoices = [row('Z', 'ZAL', 4000, { order_total: 12_300, advance_amount: 4920 })]
  db.tables.sales_invoice_items = [line('Z', 10_000), line('R', 10_000)]
})
const addFinal = () =>
  db.tables.sales_invoices.push(
    row('R', 'ROZ', 6000, {
      order_total: 12_300,
      advance_invoices: [{ id: 'Z', number: 'FV/Z', ksef_number: null, gross_total: 4920, vat_breakdown: br(4000) }],
    }),
  )

describe('korekta faktury zaliczkowej', () => {
  it('zwrot połowy zaliczki: suma to różnica, a w pliku jest zapłata i zamówienie przed korektą', async () => {
    const b = ok(await build(input('Z', 10_000, { advance_amount: '2460' })))
    expect(b.row).toMatchObject({ kind: 'KOR_ZAL', net_total: -2000, vat_total: -460, gross_total: -2460 })
    expect(b.row).toMatchObject({ order_total: 12_300, advance_amount: 2460 })
    const xml = xmlOf(b)
    expect(xml).toContain('<RodzajFaktury>KOR_ZAL</RodzajFaktury>')
    expect(xml).toContain('<P_15>-2460.00</P_15>')
    expect(xml).toContain('<P_15ZK>4920.00</P_15ZK>')
    expect(xml.match(/<StanPrzedZ>1</g)).toHaveLength(1)
    expect(xml).not.toContain('<FaWiersz>')
    expect(xsdErrors(xml, XSD)).toBeNull()
  })
  it('zwrot całości: zamówienie i zaliczka do zera', async () => {
    const b = ok(await build(input('Z', 0, { advance_amount: '0' })))
    expect(b.row).toMatchObject({ net_total: -4000, gross_total: -4920, order_total: 0, advance_amount: 0 })
    expect(xsdErrors(xmlOf(b), XSD)).toBeNull()
  })
  it('bez podanej kwoty zaliczka się nie zmienia; wyższa niż zamówienie → odmowa', async () => {
    expect(ok(await build(input('Z', 10_000))).row).toMatchObject({ gross_total: 0, advance_amount: 4920 })
    expect(await build(input('Z', 3000))).toEqual({ error: expect.stringContaining('nie może być wyższa') })
    expect(await build(input('Z', 10_000, { advance_amount: '-1' }))).toHaveProperty('error')
  })
  it('kolejna korekta liczy od stanu po poprzedniej, a faktura końcowa odlicza to, co zostało', async () => {
    const first = row('K1', 'KOR_ZAL', -2000, { corrected_invoice_id: 'Z', order_total: 12_300, advance_amount: 2460 })
    db.tables.sales_invoices.push(first)
    db.tables.sales_invoice_items.push(line('K1', 10_000))
    const b = ok(await build(input('Z', 10_000, { advance_amount: '1230' })))
    expect(b.row.gross_total).toBe(-1230)
    expect(amountBeforeCorrection(b.row)).toBe(2460)
    expect(await resolveAdvances(C, ['Z'])).toMatchObject([{ gross_total: 2460, vat_breakdown: [{ net: 2000 }] }])
    db.tables.sales_invoices.push(row('K2', 'KOR_ZAL', -2000, { corrected_invoice_id: 'Z', advance_amount: 0 }))
    expect(await resolveAdvances(C, ['Z'])).toEqual({ error: expect.stringContaining('skorygowana do zera') })
  })
  it('zaliczka rozliczona fakturą końcową: korektę wystawia się do faktury końcowej', async () => {
    addFinal()
    expect(await build(input('Z', 10_000, { advance_amount: '0' }))).toEqual({
      error: expect.stringContaining('korektę faktury końcowej'),
    })
  })
  it('szkic faktury końcowej sprzed korekty zaliczki nie wychodzi ze starą kwotą', async () => {
    addFinal()
    db.tables.sales_invoices.find(r => r.id === 'R')!.status = 'draft'
    db.tables.sales_invoices.push(row('K1', 'KOR_ZAL', -2000, { corrected_invoice_id: 'Z', advance_amount: 2460 }))
    const run = vi.fn(async () => ({ number: 'R' }))
    expect(await issueWithAdvances('R', run)).toEqual({ error: expect.stringContaining('przez inną korektę') })
    expect(run).not.toHaveBeenCalled()
  })
})

describe('korekta faktury końcowej', () => {
  it('rabat 1 000 netto: różnica, pozostało do zapłaty przed korektą i lista zaliczek', async () => {
    addFinal()
    const b = ok(await build(input('R', 9000)))
    expect(b.row).toMatchObject({ kind: 'KOR_ROZ', net_total: -1000, gross_total: -1230, order_total: 11_070 })
    const xml = xmlOf(b)
    expect(xml).toContain('<RodzajFaktury>KOR_ROZ</RodzajFaktury>')
    // 12 300 zamówienia − 4 920 zaliczki
    expect(xml).toContain('<P_15ZK>7380.00</P_15ZK>')
    expect(xml).toContain('<NrFaZaliczkowej>FV/Z</NrFaZaliczkowej>')
    expect(xml.match(/<StanPrzed>1</g)).toHaveLength(1)
    expect(xsdErrors(xml, XSD)).toBeNull()
  })
  it('zwykła faktura dalej daje zwykłą korektę bez kwoty P_15ZK', async () => {
    db.tables.sales_invoices.push(row('V', 'VAT', 10_000))
    db.tables.sales_invoice_items.push(line('V', 10_000))
    const b = ok(await build(input('V', 9000)))
    expect(b.row).toMatchObject({ kind: 'KOR', order_total: null, advance_amount: null })
    expect(xmlOf(b)).not.toContain('P_15ZK')
  })
})
