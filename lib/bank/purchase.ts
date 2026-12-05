import { createServiceRoleClient } from '@/lib/supabase/server'
import { purchaseStatus, type PurchaseInvoice } from './purchase-rank'
import { round2 } from './text'
import type { BankTx } from './matching'

/**
 * Zapłaty faktur zakupowych z wyciągu. Powiązania są w purchase_invoice_payments,
 * a paid_amount / payment_status faktury zmieniamy o kwotę powiązania (żeby nie skasować
 * oznaczeń „zapłacona” wprowadzonych ręcznie na liście faktur).
 */

const PURCHASE_COLS =
  'id, company_id, invoice_number, seller_name, seller_nip, issue_date, currency, net_amount, vat_amount, gross_amount, paid_amount, payment_status, subject_type, review_status'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toPurchase(r: any): PurchaseInvoice {
  return {
    id: r.id,
    number: r.invoice_number ?? null,
    seller_name: r.seller_name ?? null,
    seller_nip: r.seller_nip ?? null,
    issue_date: r.issue_date ?? null,
    currency: r.currency ?? 'PLN',
    net: Number(r.net_amount ?? 0),
    vat: Number(r.vat_amount ?? 0),
    gross: Number(r.gross_amount ?? 0),
    paid_amount: Number(r.paid_amount ?? 0),
    payment_status: r.payment_status ?? 'unpaid',
  }
}

/** Niezapłacone (lub częściowo zapłacone) faktury zakupowe firmy z KSeF. */
export async function openPurchaseInvoices(companyId: string): Promise<PurchaseInvoice[]> {
  const { data } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select(PURCHASE_COLS)
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .in('payment_status', ['unpaid', 'partial', 'transfer_ordered'])
    .not('review_status', 'in', '(rejected,hidden)')
    .gt('gross_amount', 0)
    .order('issue_date', { ascending: false })
    .limit(2000)
  return (data ?? []).map(toPurchase)
}

/** Jedna faktura zakupowa tej firmy (null, gdy nie istnieje, jest z innej firmy albo nie jest zakupowa). */
export async function loadPurchase(companyId: string, id: string): Promise<PurchaseInvoice | null> {
  const { data } = await createServiceRoleClient()
    .from('ksef_imported_invoices')
    .select(PURCHASE_COLS)
    .eq('id', id)
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject2')
    .maybeSingle()
  return data ? toPurchase(data) : null
}

export async function addPaid(invoiceId: string, delta: number, date: string | null) {
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase.from('ksef_imported_invoices').select('gross_amount, paid_amount, paid_at').eq('id', invoiceId).maybeSingle()
  if (!inv) return
  const gross = Number(inv.gross_amount ?? 0)
  const paid = round2(Math.max(0, Number(inv.paid_amount ?? 0) + delta))
  const status = purchaseStatus(gross, paid)
  const { error } = await supabase
    .from('ksef_imported_invoices')
    .update({
      paid_amount: paid || null,
      payment_status: status,
      paid_at: status === 'paid' ? (delta > 0 ? date : inv.paid_at) : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', invoiceId)
  if (error) throw new Error(error.message)
}

export interface PurchasePart {
  id: string
  amount: number
  split_payment?: boolean
  vat_amount?: number | null
}

/** Wiąże wydatek z wyciągu z fakturami zakupowymi (faktury muszą być sprawdzone wcześniej: ta sama firma, Subject2). */
export async function applyPurchaseMatch(tx: BankTx, parts: PurchasePart[], userId: string | null) {
  const supabase = createServiceRoleClient()
  if (tx.amount >= 0) throw new Error('Z fakturą zakupową można powiązać tylko wydatek')
  const free = round2(Math.abs(tx.amount) - tx.matched_amount)
  const total = round2(parts.reduce((s, p) => s + p.amount, 0))
  if (total <= 0) throw new Error('Kwota dopasowania musi być większa od zera')
  if (total > free + 0.005) throw new Error(`Do rozliczenia zostało ${free.toFixed(2)} ${tx.currency}`)
  const rows = parts.map(p => ({
    company_id: tx.company_id,
    ksef_invoice_id: p.id,
    bank_transaction_id: tx.id,
    amount: round2(p.amount),
    payment_date: tx.booking_date,
    split_payment: !!p.split_payment,
    vat_amount: p.vat_amount ?? null,
    source: 'bank_file',
    note: [tx.counterparty_name, tx.title].filter(Boolean).join(' · ').slice(0, 500) || null,
    created_by: userId,
  }))
  const { error } = await supabase.from('purchase_invoice_payments').insert(rows)
  if (error) throw new Error(error.message)
  for (const p of parts) await addPaid(p.id, round2(p.amount), tx.booking_date)
  const matched = round2(tx.matched_amount + total)
  await supabase.from('bank_transactions').update({ matched_amount: matched, status: 'matched' }).eq('id', tx.id)
  return matched
}

/** Cofa powiązania wydatku z fakturami zakupowymi (zwraca, czy coś było do cofnięcia). */
export async function undoPurchaseMatch(tx: BankTx): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const { data: pays, error } = await supabase.from('purchase_invoice_payments').select('id, ksef_invoice_id, amount').eq('bank_transaction_id', tx.id)
  if (error || !pays?.length) return false
  await supabase.from('purchase_invoice_payments').delete().eq('bank_transaction_id', tx.id)
  for (const p of pays) await addPaid(p.ksef_invoice_id as string, -Number(p.amount), null)
  return true
}
