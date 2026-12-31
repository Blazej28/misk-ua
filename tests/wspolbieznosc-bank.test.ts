import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb, gate } from './helpers/chaos-supabase'
import { withBankRpc } from './helpers/bank-rpc'

// wyciąg bankowy – cofnięcie dopasowania przy awarii bazy
// i dwa równoczesne dopasowania różnych operacji do tej samej faktury zakupowej.

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))

import { applyMatch, undoMatch, type BankTx } from '@/lib/bank/matching'
import { applyPurchaseMatch } from '@/lib/bank/purchase'

beforeEach(() => {
  db = withBankRpc(new ChaosDb())
})

const tx = (id: string, amount: number, over: Partial<BankTx> = {}): BankTx => ({
  id,
  company_id: 'F',
  booking_date: '2026-12-10',
  amount,
  currency: 'PLN',
  counterparty_name: 'Kontrahent',
  counterparty_account: null,
  title: 'FV 1/12/2026',
  status: 'new',
  matched_amount: 0,
  ...over,
})
const row = (t: BankTx) => db.rows('bank_transactions').find(r => r.id === t.id)!
const failFirst = (table: string, op: string) => {
  let done = false
  db.failWhen(o => {
    if (!done && o.table === table && o.op === op) {
      done = true
      return true
    }
    return false
  })
}

describe('wpływ na fakturę sprzedaży: „Cofnij dopasowanie” przy awarii bazy', () => {
  beforeEach(() => {
    db.rows('sales_invoices').push({
      id: 'S1',
      company_id: 'F',
      number: 'FV 1/12/2026',
      status: 'issued',
      kind: 'VAT',
      gross_total: 100,
      paid_amount: 0,
      payment_status: 'unpaid',
    })
  })

  it('błąd usunięcia wpłat → operacja nie wraca do „nowych”, a ponowne dopasowanie nie dubluje wpłaty', async () => {
    const t = tx('T1', 100)
    db.rows('bank_transactions').push({ ...t })
    await applyMatch(t, [{ source: 'app', id: 'S1', amount: 100 }], 'U')
    expect(db.rows('sales_invoice_payments')).toHaveLength(1)
    failFirst('misk_bank_unmatch', 'rpc')
    const matched = { ...t, status: 'matched' as const, matched_amount: 100 }
    await undoMatch(matched).catch(() => null)
    const r = row(t)
    if (r.status === 'new') {
      // operacja wolna (np. automat dopasuje ją znów) – wpłata musi zniknąć
      await applyMatch({ ...t }, [{ source: 'app', id: 'S1', amount: 100 }], null)
    }
    expect(db.rows('sales_invoice_payments')).toHaveLength(1)
  })
})

describe('wydatek na fakturę zakupową', () => {
  beforeEach(() => {
    db.rows('ksef_imported_invoices').push({
      id: 'P1',
      company_id: 'F',
      subject_type: 'Subject2',
      invoice_number: 'FZ 7/2026',
      gross_amount: 1000,
      paid_amount: null,
      payment_status: 'unpaid',
    })
  })
  const inv = () => db.rows('ksef_imported_invoices')[0]

  it('dwa równoczesne dopasowania dwóch przelewów po 500 zł do faktury 1000 zł → zapłacone 1000 zł', async () => {
    const a = tx('A', -500)
    const b = tx('B', -500)
    db.rows('bank_transactions').push({ ...a }, { ...b })
    // Przeplecenie jak przy dwóch kartach / automacie i ręcznym dopasowaniu: oba żądania czytają fakturę
    // zanim którekolwiek zapisze nową kwotę zapłaty
    const g = gate()
    let reads = 0
    db.before(async o => {
      if (o.table === 'ksef_imported_invoices' && o.op === 'select' && ++reads >= 4) g.open()
      if (o.table === 'ksef_imported_invoices' && o.op === 'update' && reads < 4) await g.wait()
    })
    await Promise.all([
      applyPurchaseMatch(a, [{ id: 'P1', amount: 500 }], 'U'),
      applyPurchaseMatch(b, [{ id: 'P1', amount: 500 }], 'V'),
    ])
    expect(db.rows('purchase_invoice_payments')).toHaveLength(2)
    expect(Number(inv().paid_amount)).toBe(1000)
    expect(inv().payment_status).toBe('paid')
  })

  it('„Cofnij dopasowanie” przy awarii usunięcia zapłaty → kwota zapłaty i operacja bez zmian', async () => {
    const a = tx('A', -1000)
    db.rows('bank_transactions').push({ ...a })
    await applyPurchaseMatch(a, [{ id: 'P1', amount: 1000 }], 'U')
    expect(Number(inv().paid_amount)).toBe(1000)
    failFirst('misk_bank_unmatch', 'rpc')
    await undoMatch({ ...a, status: 'matched', matched_amount: 1000 }).catch(() => null)
    const pays = db.rows('purchase_invoice_payments')
    const paid = Number(inv().paid_amount ?? 0)
    // spójność: suma powiązań z wyciągu = zapłacona kwota faktury
    expect(paid).toBe(pays.reduce((s, p) => s + Number(p.amount), 0))
    if (row(a).status === 'new') expect(pays).toHaveLength(0)
  })
})
