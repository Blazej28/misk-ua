import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { openInvoices, rankCandidates, type BankTx } from '@/lib/bank/matching'
import { openPurchaseInvoices } from '@/lib/bank/purchase'
import { noInvoiceReason, rankPurchaseCandidates } from '@/lib/bank/purchase-rank'
import { isUncovered } from '@/lib/bank/coverage'

export const dynamic = 'force-dynamic'

/**
 * GET /api/invoicing/bank/transactions?company_id&status=todo|uncovered|matched|ignored|outgoing|all[&import_id]
 *  - todo: nierozliczone wpływy i wydatki,
 *  - uncovered: operacje bez pokrycia w fakturach (bez ZUS, podatków, wynagrodzeń, opłat bankowych…),
 *  - przy wpływach propozycje faktur sprzedaży, przy wydatkach — faktur zakupowych z KSeF.
 */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, undefined, 'finance')
  if (g.error) return g.error
  const status = p.get('status') ?? 'todo'
  const supabase = createServiceRoleClient()
  let q = supabase
    .from('bank_transactions')
    .select('id, company_id, bank_account_id, booking_date, amount, currency, counterparty_name, counterparty_account, title, status, matched_amount')
    .eq('company_id', companyId!)
    .order('booking_date', { ascending: false })
    .limit(300)
  if (status === 'todo' || status === 'uncovered') q = q.eq('status', 'new')
  else if (status === 'outgoing') q = q.lt('amount', 0)
  else if (status === 'matched' || status === 'ignored') q = q.eq('status', status)
  const account = p.get('bank_account_id')
  if (account) q = q.eq('bank_account_id', account)
  const importId = p.get('import_id')
  if (importId) q = q.eq('import_id', importId)
  const { data, error } = await q
  if (error) return dbError(error.message)
  let rows = ((data ?? []) as BankTx[]).map(r => ({ ...r, amount: Number(r.amount), matched_amount: Number(r.matched_amount) }))
  if (status === 'uncovered') rows = rows.filter(isUncovered)

  // Liczniki zakładek: nierozliczone i bez pokrycia
  const { data: open } = await supabase
    .from('bank_transactions')
    .select('amount, matched_amount, status, title, counterparty_name')
    .eq('company_id', companyId!)
    .eq('status', 'new')
    .limit(5000)
  const openRows = (open ?? []).map(r => ({ ...r, id: '', amount: Number(r.amount), matched_amount: Number(r.matched_amount) }))
  const todo = openRows.length
  const uncovered = openRows.filter(isUncovered).length

  // Propozycje dla nierozliczonych wpływów
  const needs = rows.filter(r => r.amount > 0 && r.amount - r.matched_amount > 0.005 && r.status !== 'ignored')
  const invoices = needs.length ? await openInvoices(companyId!) : []
  const needsOut = rows.filter(r => r.amount < 0 && Math.abs(r.amount) - r.matched_amount > 0.005 && r.status !== 'ignored')
  const purchases = needsOut.length ? await openPurchaseInvoices(companyId!) : []
  const withCandidates = rows.map(r => ({
    ...r,
    no_invoice_reason: noInvoiceReason(r),
    ...(needs.includes(r) ? { candidates: rankCandidates(r, invoices) } : {}),
    ...(needsOut.includes(r) ? { candidates: rankPurchaseCandidates(r, purchases) } : {}),
  }))

  // Przy rozliczonych: na jakie faktury poszła wpłata
  const matchedIds = rows.filter(r => r.matched_amount > 0).map(r => r.id)
  let payments: Record<string, { invoice_id: string | null; ksef_invoice_id: string | null; amount: number; number?: string | null; purchase?: boolean; split_payment?: boolean }[]> = {}
  if (matchedIds.length) {
    const { data: pays } = await supabase
      .from('sales_invoice_payments')
      .select('bank_transaction_id, invoice_id, ksef_invoice_id, amount, sales_invoices(number), ksef_imported_invoices(invoice_number)')
      .in('bank_transaction_id', matchedIds)
    payments = {}
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const pRow of (pays ?? []) as any[]) {
      const list = (payments[pRow.bank_transaction_id] ??= [])
      list.push({
        invoice_id: pRow.invoice_id,
        ksef_invoice_id: pRow.ksef_invoice_id,
        amount: Number(pRow.amount),
        number: pRow.sales_invoices?.number ?? pRow.ksef_imported_invoices?.invoice_number ?? null,
      })
    }
  }
  const outIds = rows.filter(r => r.matched_amount > 0 && r.amount < 0).map(r => r.id)
  if (outIds.length) {
    // Tabela z migracji 019; bez niej po prostu nie pokazujemy powiązań
    const { data: pp } = await supabase
      .from('purchase_invoice_payments')
      .select('bank_transaction_id, ksef_invoice_id, amount, split_payment, ksef_imported_invoices(invoice_number, company_id)')
      .in('bank_transaction_id', outIds)
      .eq('company_id', companyId!)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const pRow of (pp ?? []) as any[]) {
      ;(payments[pRow.bank_transaction_id] ??= []).push({
        invoice_id: null,
        ksef_invoice_id: pRow.ksef_invoice_id,
        amount: Number(pRow.amount),
        number: pRow.ksef_imported_invoices?.invoice_number ?? null,
        purchase: true,
        split_payment: !!pRow.split_payment,
      })
    }
  }
  return NextResponse.json({ transactions: withCandidates.map(r => ({ ...r, payments: payments[r.id] ?? [] })), todo, uncovered })
}
