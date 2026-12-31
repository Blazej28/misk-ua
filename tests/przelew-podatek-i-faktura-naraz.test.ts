/**
 * SEC-30: przelew rozliczany z podatkiem w chwili, gdy inny proces rozlicza go z fakturą, nie liczy się dwa razy.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb, type OpInfo } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/push/send', () => ({ sendPushToUser: async () => 0 }))

import { linkPayment, matchTaxPayments, unlinkPayment } from '@/lib/tax/payments'
import { fillTaxHistoryFromBank } from '@/lib/tax/history'

const tx = () => db.rows('bank_transactions')[0]
const pays = () => db.rows('tax_obligation_payments')
/** Inny proces rozlicza przelew z fakturą tuż przed pierwszym zapisem automatu podatków. */
const invoiceWins = () => {
  let done = false
  db.before((o: OpInfo) => {
    if (done || o.op === 'select' || !['bank_transactions', 'tax_obligation_payments'].includes(o.table)) return
    done = true
    Object.assign(tx(), { status: 'matched', matched_amount: 500, invoice: 'FV' })
  })
}

beforeEach(() => {
  db = new ChaosDb()
  db.unique('tax_obligation_payments', ['bank_transaction_id'])
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.rows('bank_transactions').push({
    id: 'T',
    company_id: 'F',
    amount: -500,
    matched_amount: 0,
    status: 'new',
    booking_date: '2026-12-20',
    title: '/TI/N1234563218/OKR/26M11/SFP/VAT-7',
    counterparty_name: 'Urząd Skarbowy',
  })
  for (const id of ['A', 'B'])
    db.rows('tax_obligations').push({
      id,
      company_id: 'F',
      month: '2026-11',
      tax_type: id === 'A' ? 'VAT' : 'CIT',
      amount: 500,
      paid_amount: 0,
      status: 'pending',
      due_date: '2026-12-28',
      sent_at: '2026-12-15T10:00:00Z',
    })
})

describe('przelew z podatkiem i z fakturą naraz', () => {
  it('bez wyścigu: automat przypisuje przelew do podatku', async () => {
    expect((await matchTaxPayments('F')).linked).toHaveLength(1)
    expect(tx()).toMatchObject({ status: 'matched', matched_amount: 500 })
    expect(pays()).toHaveLength(1)
  })
  it('automat: faktura była pierwsza – brak zapłaty podatku', async () => {
    invoiceWins()
    expect((await matchTaxPayments('F')).linked).toHaveLength(0)
    expect(pays()).toHaveLength(0)
  })
  it('historia z wyciągów: faktura była pierwsza – brak zapłaty podatku', async () => {
    db.tables.tax_obligations = []
    invoiceWins()
    expect(await fillTaxHistoryFromBank('F')).toMatchObject({ linked: 0, created: 0 })
    expect(pays()).toHaveLength(0)
    expect(db.rows('tax_obligations')).toHaveLength(0)
  })
  it('ręcznie: faktura była pierwsza – komunikat i brak zapłaty', async () => {
    invoiceWins()
    expect(await linkPayment('F', 'T', 'A', 'u')).toHaveProperty('error')
    expect(pays()).toHaveLength(0)
  })
  it('błąd zapisu zapłaty zwraca przelew do nierozliczonych', async () => {
    db.failWhen(o => o.table === 'tax_obligation_payments' && o.op === 'insert')
    expect(await linkPayment('F', 'T', 'A', 'u')).toHaveProperty('error')
    expect(tx()).toMatchObject({ status: 'new', matched_amount: 0 })
  })
  it('zmiana podatku: jeden zapis, a błąd zostawia poprzednie przypisanie', async () => {
    expect(await linkPayment('F', 'T', 'A', 'u')).toEqual({ ok: true })
    expect(await linkPayment('F', 'T', 'B', 'u')).toEqual({ ok: true })
    expect(pays()).toMatchObject([{ obligation_id: 'B', amount: 500 }])
    expect(db.rows('tax_obligations').map(o => o.paid_amount)).toEqual([0, 500])
    db.failWhen(o => o.table === 'tax_obligation_payments' && (o.op === 'insert' || o.op === 'update'))
    expect(await linkPayment('F', 'T', 'A', 'u')).toHaveProperty('error')
    expect(pays()).toMatchObject([{ obligation_id: 'B' }])
  })
  it('drugie odłączenie naraz nie zeruje przelewu rozliczonego już z fakturą', async () => {
    await linkPayment('F', 'T', 'A', 'u')
    let done = false
    db.before(o => {
      if (done || o.table !== 'tax_obligation_payments' || o.op !== 'delete') return
      done = true
      db.tables.tax_obligation_payments = []
      Object.assign(tx(), { status: 'matched', matched_amount: 500, invoice: 'FV' })
    })
    expect(await unlinkPayment('F', 'T')).toHaveProperty('error')
    expect(tx()).toMatchObject({ status: 'matched', matched_amount: 500 })
  })
})
