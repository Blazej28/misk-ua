/**
 * Przelew rozliczony z podatkiem, pożyczką albo przedpłatą nie wraca do „nowych” przez dokument podpięty do operacji,
 * a pożyczka i przedpłata nie przejmują przelewu rozliczonego w tej samej chwili (przegląd 30.12.2026).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb } from './helpers/chaos-supabase'

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { syncTxCoverage } from '@/lib/documents/payment'
import { pinTxs } from '@/lib/financing/store'
import { markTopUp } from '@/lib/bank/prepaid'

const tx = () => db.rows('bank_transactions')[0]
/** Inny proces rozlicza przelew z fakturą tuż przed zapisem. */
const invoiceWins = () => {
  let done = false
  db.before(o => {
    if (done || o.table !== 'bank_transactions' || o.op !== 'update') return
    done = true
    Object.assign(tx(), { status: 'matched', matched_amount: 500, invoice: 'FV' })
  })
}

beforeEach(() => {
  db = new ChaosDb()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db.rows('bank_transactions').push({ id: 'T', company_id: 'F', amount: -500, matched_amount: 0, status: 'new' })
})

describe('dokument przy operacji z wyciągu', () => {
  it('podpięty i odpięty dokument: jak dotąd', async () => {
    db.rows('documents').push({ id: 'D', bank_transaction_id: 'T', amount: 500 })
    await syncTxCoverage('T')
    expect(tx()).toMatchObject({ status: 'matched', matched_amount: 500 })
    db.tables.documents = []
    await syncTxCoverage('T')
    expect(tx()).toMatchObject({ status: 'new', matched_amount: 0 })
  })
  it('odpięcie dokumentu nie rusza przelewu rozliczonego z podatkiem', async () => {
    Object.assign(tx(), { status: 'matched', matched_amount: 500 })
    db.rows('tax_obligation_payments').push({ id: 'P', bank_transaction_id: 'T', amount: 500 })
    await syncTxCoverage('T')
    expect(tx()).toMatchObject({ status: 'matched', matched_amount: 500 })
  })
  it.each(['financing_id', 'prepaid_account_id'])('ani z %s', async col => {
    Object.assign(tx(), { status: 'matched', matched_amount: 500, [col]: 'X' })
    await syncTxCoverage('T')
    expect(tx()).toMatchObject({ status: 'matched', matched_amount: 500 })
  })
  it('błąd odczytu wpłat niczego nie zmienia', async () => {
    Object.assign(tx(), { status: 'matched', matched_amount: 500 })
    db.failWhen(o => o.table === 'purchase_invoice_payments')
    await syncTxCoverage('T')
    expect(tx()).toMatchObject({ status: 'matched', matched_amount: 500 })
  })
  it('faktura rozliczona w tej samej chwili zostaje', async () => {
    invoiceWins()
    await syncTxCoverage('T')
    expect(tx()).toMatchObject({ status: 'matched', invoice: 'FV', matched_amount: 500 })
  })
})

describe('pożyczka i przedpłata naraz z fakturą', () => {
  it('pożyczka nie przejmuje rozliczonego przelewu', async () => {
    invoiceWins()
    expect(await pinTxs(db as never, 'F', 'FIN', ['T'])).toBe(0)
    expect(tx().financing_id).toBeUndefined()
  })
  it('przedpłata nie przejmuje rozliczonego przelewu', async () => {
    invoiceWins()
    await expect(markTopUp({ ...tx() } as never, { id: 'A', company_id: 'F' } as never, 'u', false)).rejects.toThrow(
      'щойно хтось розрахував',
    )
    expect(tx()).toMatchObject({ matched_amount: 500 })
    expect(tx().prepaid_account_id).toBeUndefined()
  })
})
