import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ChaosDb, gate } from './helpers/chaos-supabase'
import { withBankRpc } from './helpers/bank-rpc'

// Pozostałości audytu architektury 20.12.2026: rozliczenia faktur (AR1-N03, N05, N11) i prowizje przerwane w połowie (N08)

let db: ChaosDb
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => db }))
vi.mock('@/lib/auth/company-access', () => ({
  requireCompanyAccess: async () => ({
    access: { user: { id: 'U' }, role: 'company_owner', permissions: [], isSuperAdmin: false },
  }),
}))
vi.mock('@/lib/invoicing/api-guard', () => ({
  guardCompany: async () => ({ user: { id: 'U' } }),
  dbError: (message: string) => Response.json({ error: message }, { status: 500 }),
}))
vi.mock('@/lib/invoicing/invoice-service', async orig => ({
  ...(await orig<object>()),
  sellerSnapshot: async () => ({ nip: '5261040828', name: 'Biuro' }),
}))

import { DELETE } from '@/app/api/invoicing/payments/[paymentId]/route'
import { undoMatch, type BankTx } from '@/lib/bank/matching'
import { applyPurchaseMatch, openPurchaseInvoices, undoPurchaseMatch } from '@/lib/bank/purchase'
import { settlePurchaseCorrections } from '@/lib/bank/corrections'
import { markOffsetUndoable, type PaymentTarget } from '@/lib/invoicing/payments'
import { applyDeductions } from '@/lib/invoicing/contracts'
import { recoverPendingCommissions } from '@/lib/office-commission/server'

const FIRMA = 'F'
beforeEach(() => {
  db = withBankRpc(new ChaosDb())
  db.clock = Date.now()
})

const tx = (id: string, amount: number): BankTx => ({
  id,
  company_id: FIRMA,
  booking_date: '2026-12-10',
  amount,
  currency: 'PLN',
  counterparty_name: 'Kontrahent',
  counterparty_account: null,
  title: 'FV',
  status: 'new',
  matched_amount: 0,
})

describe('wpłata na fakturę z archiwum poprzedniego programu', () => {
  beforeEach(() => {
    db.rows('archived_invoices').push({
      id: 'A1',
      company_id: FIRMA,
      kind: 'sale',
      gross_amount: 200,
      gross_total: 200,
      gross: 200,
      paid_amount: 200,
      payment_status: 'paid',
    })
    db.rows('sales_invoice_payments').push({
      id: 'P1',
      company_id: FIRMA,
      archived_invoice_id: 'A1',
      amount: 200,
      payment_date: '2026-12-01',
      bank_transaction_id: 'T1',
    })
    db.rows('bank_transactions').push({ ...tx('T1', 200), status: 'matched', matched_amount: 200 })
  })
  const inv = () => db.rows('archived_invoices')[0]

  it('usunięcie wpłaty przelicza fakturę (nie zostaje „zapłacona”)', async () => {
    const res = await DELETE({} as never, { params: Promise.resolve({ paymentId: 'P1' }) })
    expect(res.status).toBe(200)
    expect(Number(inv().paid_amount)).toBe(0)
    expect(inv().payment_status).toBe('unpaid')
    // Przelew z wyciągu wraca do rozliczenia
    expect(db.rows('bank_transactions')[0]).toMatchObject({ status: 'new', matched_amount: 0 })
  })
  it('„Cofnij dopasowanie” operacji bankowej też ją przelicza', async () => {
    await undoMatch({ ...tx('T1', 200), status: 'matched', matched_amount: 200 })
    expect(Number(inv().paid_amount)).toBe(0)
    expect(inv().payment_status).toBe('unpaid')
  })
})

describe('faktury zakupowe', () => {
  const purchase = (over: Record<string, unknown> = {}) => ({
    id: 'Z1',
    company_id: FIRMA,
    subject_type: 'Subject2',
    invoice_number: 'FZ 1',
    seller_nip: '5261040828',
    gross_amount: 1000,
    paid_amount: null,
    payment_status: 'unpaid',
    review_status: 'new',
    issue_date: '2026-11-01',
    ...over,
  })

  it('dwa równoczesne „Cofnij dopasowanie” odejmują zapłatę raz', async () => {
    db.rows('ksef_imported_invoices').push(purchase())
    db.rows('purchase_invoice_payments').push({
      id: 'inna',
      ksef_invoice_id: 'Z1',
      bank_transaction_id: 'T9',
      amount: 300,
    })
    db.rows('ksef_imported_invoices')[0].paid_amount = 300
    const t = tx('T1', -500)
    db.rows('bank_transactions').push({ ...t })
    await applyPurchaseMatch(t, [{ id: 'Z1', amount: 500 }], 'U')
    expect(Number(db.rows('ksef_imported_invoices')[0].paid_amount)).toBe(800)
    const g = gate()
    let reads = 0
    db.before(async o => {
      if (o.table !== 'purchase_invoice_payments') return
      if (o.op === 'select' && ++reads >= 2) g.open()
      if (o.op === 'delete') await g.wait()
    })
    await Promise.all([undoPurchaseMatch(t), undoPurchaseMatch(t)])
    expect(Number(db.rows('ksef_imported_invoices')[0].paid_amount)).toBe(300)
  })

  it('korekta „in minus” rozlicza się raz, także przy dwóch równoległych pobraniach z KSeF', async () => {
    db.rows('ksef_imported_invoices').push(
      purchase(),
      purchase({
        id: 'K1',
        invoice_number: 'KOR 1',
        gross_amount: -400,
        issue_date: '2026-11-15',
        xml_content: '<Fa><NrFaKorygowanej>FZ 1</NrFaKorygowanej></Fa>',
      }),
    )
    const g = gate()
    let starts = 0
    db.before(async o => {
      if (o.table !== 'ksef_imported_invoices') return
      if (o.op === 'select' && ++starts >= 4) g.open()
      if (o.op === 'update') await g.wait()
    })
    await Promise.all([settlePurchaseCorrections(FIRMA), settlePurchaseCorrections(FIRMA)])
    expect(Number(db.rows('ksef_imported_invoices')[0].paid_amount)).toBe(400)
  })

  it('błąd zapisu na fakturze oddaje korektę do ponownego rozliczenia', async () => {
    db.rows('ksef_imported_invoices').push(
      purchase(),
      purchase({
        id: 'K1',
        gross_amount: -400,
        xml_content: '<Fa><NrFaKorygowanej>FZ 1</NrFaKorygowanej></Fa>',
      }),
    )
    let updates = 0
    db.failWhen(o => o.table === 'ksef_imported_invoices' && o.op === 'update' && ++updates === 2)
    await expect(settlePurchaseCorrections(FIRMA)).rejects.toThrow()
    expect(db.rows('ksef_imported_invoices')[1].payment_status).toBe('unpaid')
    expect(await settlePurchaseCorrections(FIRMA)).toBe(1)
    expect(Number(db.rows('ksef_imported_invoices')[0].paid_amount)).toBe(400)
  })

  it('lista otwartych faktur: komplet ponad 1000 wierszy, a awaria to błąd, nie „nic do zapłaty”', async () => {
    db.maxRows = 1000
    for (let i = 0; i < 1500; i++)
      db.rows('ksef_imported_invoices').push(purchase({ id: `Z${String(i).padStart(5, '0')}` }))
    expect(await openPurchaseInvoices(FIRMA)).toHaveLength(1500)
    db.failWhen(o => o.table === 'ksef_imported_invoices')
    await expect(openPurchaseInvoices(FIRMA)).rejects.toThrow()
  })
})

describe('kompensaty', () => {
  beforeEach(() => {
    db.rows('sales_invoices').push({
      id: 'S1',
      company_id: FIRMA,
      number: 'FV 1',
      status: 'issued',
      kind: 'VAT',
      gross_total: 1000,
      paid_amount: 0,
      retention_amount: 0,
      payment_status: 'unpaid',
    })
  })
  const inv = () => db.rows('sales_invoices')[0]

  it('podwójne kliknięcie zapisuje jedną kompensatę, inna kwota zostaje', async () => {
    const input = { amount: 300, date: '2026-12-10', doc: 'KP 1' }
    const g = gate()
    let ins = 0
    db.before(async o => {
      if (o.table !== 'sales_invoice_payments') return
      if (o.op === 'insert' && ++ins >= 2) g.open()
      if (o.op === 'select') await g.wait()
    })
    await Promise.all([
      markOffsetUndoable({ source: 'app', id: 'S1' }, input as never, 'U'),
      markOffsetUndoable({ source: 'app', id: 'S1' }, input as never, 'U'),
    ])
    expect(db.rows('sales_invoice_payments')).toHaveLength(1)
    expect(Number(inv().paid_amount)).toBe(300)
    await markOffsetUndoable({ source: 'app', id: 'S1' }, { ...input, amount: 100 } as never, 'U')
    expect(Number(inv().paid_amount)).toBe(400)
  })

  const target = {
    source: 'app',
    id: 'S1',
    company_id: FIRMA,
    gross: 1000,
    paid_amount: 0,
    project_id: null,
  } as unknown as PaymentTarget
  const lines = [{ kind: 'cost' as const, label: 'Media', amount: 50, due_date: null }]

  it('potrącenia z automatu i ręczne w tej samej chwili → jedno rozpisanie', async () => {
    const g = gate()
    let reads = 0
    db.before(async o => {
      if (o.table === 'invoice_deductions' && o.op === 'select' && ++reads >= 2) g.open()
      if (o.table === 'sales_invoice_payments' && o.op === 'insert') await g.wait()
    })
    const r = await Promise.allSettled([
      applyDeductions(target, lines, null, 'U'),
      applyDeductions(target, lines, null, null),
    ])
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect(db.rows('invoice_deductions')).toHaveLength(1)
    expect(db.rows('sales_invoice_payments')).toHaveLength(1)
    expect(Number(inv().paid_amount)).toBe(50)
  })

  it('błąd zapisu rozpisania nie zostawia wpłaty-kompensaty bez rozpisania', async () => {
    db.failWhen(o => o.table === 'invoice_deductions' && o.op === 'insert')
    await expect(applyDeductions(target, lines, null, 'U')).rejects.toThrow()
    expect(db.rows('sales_invoice_payments')).toHaveLength(0)
  })
})

describe('prowizje biur przerwane w połowie („pending”)', () => {
  const NOW = Date.parse('2026-12-21T12:00:00Z')
  const at = (min: number) => new Date(NOW - min * 60_000).toISOString()
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'C1',
    office_company_id: 'B',
    source_number: 'FV 7/12/2026',
    planned_invoice_id: 'I1',
    reason: 'invoice',
    corrects_commission_id: null,
    status: 'pending',
    created_at: at(60),
    ...over,
  })
  const run = () => recoverPendingCommissions(db as never, NOW)
  const c = () => db.rows('office_commissions')[0]

  it('faktura prowizyjna już wystawiona → wiersz jest do niej podpinany (bez drugiej faktury)', async () => {
    db.rows('office_commissions').push(row())
    db.rows('sales_invoices').push({
      id: 'I1',
      status: 'issued',
      created_by: 'office-commission',
    })
    expect(await run()).toBe(1)
    expect(c()).toMatchObject({ status: 'issued', commission_invoice_id: 'I1' })
  })
  it('brak faktury → „error”, żeby zwykłe ponowienie wystawiło ją raz', async () => {
    db.rows('office_commissions').push(row())
    expect(await run()).toBe(1)
    expect(c().status).toBe('error')
  })
  it('świeży wiersz (trwające naliczanie) zostaje bez zmian', async () => {
    db.rows('office_commissions').push(row({ created_at: at(2) }))
    expect(await run()).toBe(0)
    expect(c().status).toBe('pending')
  })
})
