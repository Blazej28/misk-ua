/** Ponowione żądania, blokada wystawiania i wspólny zakres terminów na ekranach biura (23.12.2026). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { issueInvoice } from '@/lib/invoicing/invoice-service'
import { invoiceRequestHash, repeatedSave, similarInvoices } from '@/lib/invoicing/repeat-save'
import { undoMarkPaid } from '@/lib/invoicing/payments'
import { isRequestRepeat, parseRequestKey } from '@/lib/http/request-key'
import { maskEmail } from '@/lib/email/mask'
import { obligationTasks, type ObligationRow } from '@/lib/moj-dzien/core'
import { taxesDue } from '@/lib/office/queue-core'
import { dueWindowEnd } from '@/lib/tax/deadlines'

const KEY = '11111111-2222-4333-8444-555555555555'
const invoice = (o: Record<string, unknown> = {}) => ({
  id: 'i1',
  company_id: 'c',
  kind: 'VAT',
  status: 'draft',
  number: null,
  issue_date: '2026-12-23',
  gross_total: 123,
  buyer_nip: '5260250274',
  buyer_name: 'Nabywca',
  request_key: KEY,
  request_hash: 'h',
  created_at: '2026-12-23T08:00:00Z',
  issuing_at: null,
  ...o,
})
beforeEach(() => {
  db = new ChaosDb()
})

describe('wystawianie faktury', () => {
  it('błąd blokady = odmowa, faktura nie dostaje numeru', async () => {
    db.tables.sales_invoices = [invoice()]
    db.failWhen(o => o.table === 'sales_invoices' && o.op === 'update')
    const r = await issueInvoice('i1')
    expect(r).toHaveProperty('error')
    expect(db.rows('sales_invoices')[0]).toMatchObject({ status: 'draft', number: null })
    expect(db.log.some(o => o.op === 'rpc')).toBe(false)
  })

  it('ponowienie oddaje zapisaną fakturę, a zmieniona treść nie nadpisuje jej po cichu', async () => {
    const saved = invoice({ status: 'issued', number: '4/12/2026' })
    const same = await repeatedSave('c', KEY, saved, { hash: 'h', issue: true, userId: 'u' })
    expect(same).toEqual({ status: 200, body: { id: 'i1', number: '4/12/2026', repeated: true } })
    const other = await repeatedSave('c', KEY, saved, { hash: 'inny', issue: true, userId: 'u' })
    expect(other.status).toBe(409)
    expect(other.body).toMatchObject({ id: 'i1', issued: true })
  })

  it('skrót treści pomija potwierdzenia i rodzaj przycisku, a widzi zmianę pozycji', () => {
    const body = { company_id: 'c', items: [{ name: 'A' }] }
    expect(invoiceRequestHash({ ...body, issue: true, vat_confirm: true, request_key: KEY })).toBe(
      invoiceRequestHash({ ...body, issue: false }),
    )
    expect(invoiceRequestHash({ ...body, items: [{ name: 'B' }] })).not.toBe(invoiceRequestHash(body))
  })

  it('podobna faktura: ten sam nabywca, kwota i dzień; własna próba się nie liczy', async () => {
    db.tables.sales_invoices = [
      invoice(),
      invoice({ id: 'i2', status: 'issued', number: '3/12/2026', request_key: null }),
      invoice({ id: 'i3', gross_total: 124, request_key: null }),
      invoice({ id: 'i4', status: 'cancelled', request_key: null }),
    ]
    expect(await similarInvoices(invoice(), KEY)).toEqual(['3/12/2026'])
  })
})

describe('wpłaty', () => {
  it('drugie „Cofnij” nie przywraca wpłaty drugi raz', async () => {
    db.tables.sales_invoices = [
      invoice({ status: 'issued', number: '1/12/2026', paid_amount: 0, corrections_total: 0 }),
    ]
    db.unique('sales_invoice_payments', ['company_id', 'request_key'])
    db.defineRpc('misk_recalc_sales_payments', () => null)
    const undo = {
      key: KEY,
      removed: [{ amount: 100, payment_date: '2026-12-20', method: 'transfer', kind: 'payment' }],
    }
    await undoMarkPaid({ source: 'app', id: 'i1' }, undo, 'u')
    await undoMarkPaid({ source: 'app', id: 'i1' }, undo, 'u')
    expect(db.rows('sales_invoice_payments')).toHaveLength(1)
  })

  it('klucz próby: tylko krótki identyfikator, a powtórkę rozpoznaje po indeksie', () => {
    expect(parseRequestKey(KEY)).toBe(KEY)
    expect(parseRequestKey("x' or 1")).toBeNull()
    expect(parseRequestKey(undefined)).toBeNull()
    expect(isRequestRepeat({ code: '23505', message: 'unique constraint "sales_invoices_request_key"' })).toBe(true)
    expect(isRequestRepeat({ code: '23505', message: 'unique constraint "sales_invoices_number"' })).toBe(false)
  })
})

it('adres zaproszonego w komunikacie jest zakryty', () => {
  expect(maskEmail('zaproszona@example.test')).toBe('za••••••••@example.test')
})

describe('zakres terminów: 5 dni roboczych i całe zaległości', () => {
  const today = '2026-12-22'
  const row = (due_date: string): ObligationRow => ({
    company_id: 'a',
    tax_type: 'VAT',
    amount: 100,
    paid_amount: 0,
    due_date,
    status: 'pending',
    sent_at: null,
    client_paid_at: null,
    month: '2026-11',
  })
  const list = (due: string) => obligationTasks([row(due)], new Map(), today).length === 1
  const tile = (due: string) => taxesDue([{ id: 'x', ...row(due) } as never], today).length === 1

  it('święta nie skracają zakresu', () => {
    // 22.12.2026 (wtorek): w Ukrainie robocze są 23, 24, 25, 28 i 29 grudnia (w stanie wojennym święta są robocze)
    expect(dueWindowEnd(today)).toBe('2026-12-29')
  })
  it.each([
    ['2026-12-28', true],
    ['2026-12-30', false],
    ['2027-01-04', false],
    ['2026-11-21', true],
    ['2026-09-25', true],
  ])('termin %s: na liście i w kafelku tak samo', (due, visible) => {
    expect(list(due)).toBe(visible)
    expect(tile(due)).toBe(visible)
  })
})
