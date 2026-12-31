import { paymentStatusFor } from '@/lib/invoicing/payments'
import type { ChaosDb } from './chaos-supabase'

/**
 * Funkcje bazy z migracji 482 i 497 dla bazy w pamięci – uproszczone, żeby testy tras i automatów miały działające
 * dopasowanie. Prawdziwe funkcje (transakcja, blokady, równoległość) sprawdza tests/db/dopasowanie-wplat.test.ts.
 */
type Row = Record<string, unknown>
const r2 = (n: number) => Math.round(n * 100) / 100
const COL = { app: 'invoice_id', ksef: 'ksef_invoice_id', archive: 'archived_invoice_id' } as const
const TABLE = { app: 'sales_invoices', ksef: 'ksef_imported_invoices', archive: 'archived_invoices' } as const

export function withBankRpc(db: ChaosDb) {
  const claim = (a: Row, total: number) => {
    const t = db.rows('bank_transactions').find(r => r.id === a.p_tx && r.company_id === a.p_company)
    if (!t) throw new Error('Nie znaleziono operacji')
    if (Number(t.matched_amount) !== a.p_expected) throw new Error('Ta operacja została właśnie rozliczona')
    if (total > Math.abs(Number(t.amount)) - Number(t.matched_amount) + 0.005) throw new Error('Do rozliczenia zostało')
    return t
  }
  const sales = (source: keyof typeof COL, id: unknown) => {
    const inv = db.rows(TABLE[source]).find(r => r.id === id)
    if (!inv) return
    const paid = r2(
      db
        .rows('sales_invoice_payments')
        .filter(p => p[COL[source]] === id)
        .reduce((s, p) => s + Number(p.amount), 0),
    )
    inv.paid_amount = paid
    inv.payment_status = paymentStatusFor(
      Number(inv.gross_total ?? inv.gross_amount),
      paid,
      Number(inv.corrections_total ?? 0),
    )
  }
  const purchase = (id: unknown, delta: number) => {
    const inv = db.rows('ksef_imported_invoices').find(r => r.id === id)!
    const paid = r2(Math.max(0, Number(inv.paid_amount ?? 0) + delta))
    inv.paid_amount = paid || null
    inv.payment_status = paymentStatusFor(Number(inv.gross_amount), paid)
  }
  let n = 0
  db.defineRpc('misk_bank_match_sales', a => {
    const parts = a.p_parts as { source: keyof typeof COL; id: string; amount: number }[]
    const total = r2(parts.reduce((s, p) => s + p.amount, 0))
    const t = claim(a, total)
    for (const p of parts) {
      db.rows('sales_invoice_payments').push({
        id: `sip-${++n}`,
        company_id: a.p_company,
        [COL[p.source]]: p.id,
        amount: p.amount,
        payment_date: t.booking_date,
        bank_transaction_id: a.p_tx,
      })
      sales(p.source, p.id)
    }
    Object.assign(t, { matched_amount: r2(Number(t.matched_amount) + total), status: 'matched' })
    return t.matched_amount
  })
  db.defineRpc('misk_bank_match_purchase', a => {
    const parts = a.p_parts as { id: string; amount: number; tx_amount: number | null }[]
    const total = r2(parts.reduce((s, p) => s + (p.tx_amount ?? p.amount), 0))
    const t = claim(a, total)
    for (const p of parts) {
      const inv = db.rows('ksef_imported_invoices').find(r => r.id === p.id)
      if (!inv) throw new Error('Nie znaleziono faktury zakupowej')
      const left = r2(Number(inv.gross_amount) - Number(inv.paid_amount ?? 0))
      if (p.amount > left + 0.005) throw new Error(`Faktura ${inv.invoice_number} ma do zapłaty tylko ${left}`)
    }
    for (const p of parts) {
      db.rows('purchase_invoice_payments').push({
        ...p,
        id: `pip-${++n}`,
        company_id: a.p_company,
        ksef_invoice_id: p.id,
        bank_transaction_id: a.p_tx,
        source: 'bank_file',
      })
      purchase(p.id, p.amount)
    }
    Object.assign(t, { matched_amount: r2(Number(t.matched_amount) + total), status: 'matched' })
    return t.matched_amount
  })
  db.defineRpc('misk_delete_bank_payment', a => {
    const p = db.rows('sales_invoice_payments').find(r => r.id === a.p_payment && r.company_id === a.p_company)
    if (!p) return false
    db.tables.sales_invoice_payments = db.rows('sales_invoice_payments').filter(r => r !== p)
    for (const k of ['app', 'ksef', 'archive'] as const) if (p[COL[k]]) sales(k, p[COL[k]])
    const t = db.rows('bank_transactions').find(r => r.id === p.bank_transaction_id)
    if (t) {
      const left = r2(Math.max(0, Number(t.matched_amount) - Math.abs(Number(p.amount))))
      Object.assign(t, { matched_amount: left, status: left ? t.status : 'new', auto_match_blocked: true })
    }
    return true
  })
  db.defineRpc('misk_bank_unmatch', a => {
    const mine = (p: Row) => p.bank_transaction_id === a.p_tx
    const s = db.rows('sales_invoice_payments').filter(mine)
    const z = db.rows('purchase_invoice_payments').filter(mine)
    db.tables.sales_invoice_payments = db.rows('sales_invoice_payments').filter(p => !mine(p))
    db.tables.purchase_invoice_payments = db.rows('purchase_invoice_payments').filter(p => !mine(p))
    for (const p of s) for (const k of ['app', 'ksef', 'archive'] as const) if (p[COL[k]]) sales(k, p[COL[k]])
    for (const p of z) purchase(p.ksef_invoice_id, -Number(p.amount))
    const t = db.rows('bank_transactions').find(r => r.id === a.p_tx)
    if (t && (a.p_block || s.length + z.length)) Object.assign(t, { matched_amount: 0, status: 'new' })
    if (t && a.p_block) Object.assign(t, { auto_matched_at: null, auto_match_blocked: true })
    return s.length + z.length
  })
  return db
}
