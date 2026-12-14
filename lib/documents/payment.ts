import { createServiceRoleClient } from '@/lib/supabase/server'

// Rodzaje z „Moje dokumenty” oraz te, których używa strona Dokumenty (biuro)
export const DOCUMENT_TYPES = [
  'invoice', 'receipt', 'policy', 'note', 'contract', 'protocol',
  'license', 'other',
  'sales_invoice', 'cost_invoice', 'cash_report', 'zus_transfer', 'tax_transfer', 'bank_statement', 'unreadable', 'non_accounting',
] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

const round2 = (n: number) => Math.round(n * 100) / 100

/** Kwota w złotych z pola formularza („1 234,56” albo „1234.56”). null = puste, NaN = błędne. */
export function parseAmount(v: unknown): number | null {
  if (v === null || v === undefined) return null
  const s = String(v).replace(/\s/g, '').replace(',', '.')
  if (!s) return null
  const n = Number(s)
  if (!Number.isFinite(n) || Math.abs(n) > 1e12) return NaN
  return round2(n)
}

/** Data YYYY-MM-DD albo null. */
export function parseDate(v: unknown): string | null | undefined {
  if (v === null || v === undefined || v === '') return null
  const s = String(v)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) return undefined
  return s
}

/** Czy projekt należy do firmy. */
export async function projectInCompany(projectId: string, companyId: string) {
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('projects').select('id').eq('id', projectId).eq('company_id', companyId).maybeSingle()
  return !!data
}

/**
 * Pokrycie operacji z wyciągu przez dokumenty (paragon, faktura spoza KSeF, polisa…).
 * Operacja powiązana z fakturami (sprzedaż / zakupy) albo pominięta zostaje bez zmian —
 * tam pokrycie liczy dopasowanie faktur. W pozostałych przypadkach pokrycie = suma kwot
 * podpiętych dokumentów (dokument bez kwoty pokrywa całą operację).
 */
export async function syncTxCoverage(txId: string) {
  const supabase = createServiceRoleClient()
  const { data: tx } = await supabase.from('bank_transactions').select('id, amount, status, matched_amount').eq('id', txId).maybeSingle()
  if (!tx || tx.status === 'ignored') return
  const [sales, purchase] = await Promise.all([
    supabase.from('sales_invoice_payments').select('id', { count: 'exact', head: true }).eq('bank_transaction_id', txId),
    supabase.from('purchase_invoice_payments').select('id', { count: 'exact', head: true }).eq('bank_transaction_id', txId),
  ])
  if ((sales.count ?? 0) > 0 || (purchase.count ?? 0) > 0) return
  const { data: docs } = await supabase.from('documents').select('amount').eq('bank_transaction_id', txId)
  const total = Math.abs(Number(tx.amount))
  const covered = round2(
    Math.min(
      total,
      (docs ?? []).reduce((s, d) => s + (d.amount === null || d.amount === undefined ? total : Math.abs(Number(d.amount))), 0),
    ),
  )
  // Częściowe pokrycie: status 'matched' i mniejsze matched_amount (jak przy fakturach)
  const status = covered <= 0.005 ? 'new' : 'matched'
  await supabase.from('bank_transactions').update({ matched_amount: covered, status }).eq('id', txId)
}
