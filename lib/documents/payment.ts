import { createServiceRoleClient } from '@/lib/supabase/server'
import { txRpc } from '@/lib/supabase/tx-rpc'
import { round2 } from '@/lib/utils'

// Rodzaje z „Moje dokumenty” oraz te, których używa strona Dokumenty (biuro)
export const DOCUMENT_TYPES = [
  'invoice',
  'receipt',
  'policy',
  'note',
  'contract',
  'protocol',
  'license',
  'other',
  'sales_invoice',
  'cost_invoice',
  'cash_report',
  'zus_transfer',
  'tax_transfer',
  'bank_statement',
  'unreadable',
  'non_accounting',
] as const
export type DocumentType = (typeof DOCUMENT_TYPES)[number]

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
  const { data } = await supabase
    .from('projects')
    .select('id')
    .eq('id', projectId)
    .eq('company_id', companyId)
    .maybeSingle()
  return !!data
}

/**
 * Pokrycie operacji z wyciągu przez dokumenty (paragon, faktura spoza KSeF, polisa…).
 * Operacja powiązana z fakturami, podatkiem, pożyczką albo przedpłatą i pominięta zostaje bez zmian —
 * tam pokrycie liczy tamto rozliczenie. W pozostałych przypadkach pokrycie = suma kwot
 * podpiętych dokumentów (dokument bez kwoty pokrywa całą operację).
 */
export async function syncTxCoverage(txId: string) {
  const supabase = createServiceRoleClient()
  // Bez pewnego odczytu niczego nie zmieniamy: błąd liczony jako „brak powiązań” cofał rozliczony przelew do nowych
  const skip = (e: { message: string }) => console.error('[documents] pokrycie operacji:', e.message)
  const done = await txRpc<null>('misk_tx_coverage', { p_tx: txId })
  if (done.error) return skip(done.error)
  if (!done.missing) return
  // Baza bez migracji 540
  const { data: tx, error: txErr } = await supabase
    .from('bank_transactions')
    .select('id, amount, status, matched_amount, financing_id, prepaid_account_id')
    .eq('id', txId)
    .maybeSingle()
  if (txErr) return skip(txErr)
  // Pożyczka i zasilenie konta przedpłatowego mają własne rozliczenie
  if (!tx || tx.status === 'ignored' || tx.financing_id || tx.prepaid_account_id) return
  for (const table of ['sales_invoice_payments', 'purchase_invoice_payments', 'tax_obligation_payments'] as const) {
    const { data, error } = await supabase.from(table).select('id').eq('bank_transaction_id', txId).limit(1)
    if (error) return skip(error)
    if (data?.length) return
  }
  const { data: docs, error: docsErr } = await supabase
    .from('documents')
    .select('amount')
    .eq('bank_transaction_id', txId)
  if (docsErr) return skip(docsErr)
  const total = Math.abs(Number(tx.amount))
  const covered = round2(
    Math.min(
      total,
      (docs ?? []).reduce(
        (s, d) => s + (d.amount === null || d.amount === undefined ? total : Math.abs(Number(d.amount))),
        0,
      ),
    ),
  )
  // Częściowe pokrycie: status 'matched' i mniejsze matched_amount (jak przy fakturach)
  const status = covered <= 0.005 ? 'new' : 'matched'
  // Tylko gdy nikt nie rozliczył tej operacji w międzyczasie (faktura, podatek, pożyczka)
  const save = supabase
    .from('bank_transactions')
    .update({ matched_amount: covered, status })
    .eq('id', txId)
    .eq('status', tx.status)
  const { error } = await (tx.matched_amount === null
    ? save.is('matched_amount', null)
    : save.eq('matched_amount', tx.matched_amount))
  if (error) skip(error)
}

/** Zmiana dokumentu razem z pokryciem operacji `txs` (dotychczasowej i nowej) – jedna transakcja, gdy dotyczy operacji. */
export async function saveDocumentTx(
  id: string,
  companyId: string,
  patch: Record<string, unknown>,
  txs: (string | null)[],
): Promise<{ data: Record<string, unknown> | null; error: { message: string } | null }> {
  const touched = [...new Set(txs.filter((t): t is string => !!t))]
  if (touched.length) {
    const saved = await txRpc<Record<string, unknown> | null>('misk_save_document_tx', {
      p_id: id,
      p_company: companyId,
      p_patch: patch,
    })
    if (!saved.missing)
      return { data: saved.data, error: saved.error ?? (saved.data ? null : { message: 'Nie znaleziono dokumentu' }) }
  }
  const { data, error } = await createServiceRoleClient()
    .from('documents')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single()
  if (!error) for (const t of touched) await syncTxCoverage(t)
  return { data, error }
}

/** Usunięcie dokumentu razem z pokryciem operacji, pod którą był podpięty. Zwraca błąd albo null. */
export async function deleteDocumentTx(id: string, companyId: string, txId: string | null) {
  if (txId) {
    const saved = await txRpc<unknown>('misk_save_document_tx', { p_id: id, p_company: companyId, p_patch: null })
    if (!saved.missing) return saved.error
  }
  const { error } = await createServiceRoleClient().from('documents').delete().eq('id', id)
  if (!error && txId) await syncTxCoverage(txId)
  return error
}
