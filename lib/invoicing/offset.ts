/**
 * Kompensata / potrącenie: faktura rozliczona bez przelewu i gotówki – wzajemne należności
 * z kontrahentem (faktura przeciwstawna, nota kompensacyjna, potrącenie z umowy).
 * Część bez serwera: wspólna dla listy, okna i API.
 *
 * Sprzedaż: wpłata z method 'compensation' w sales_invoice_payments (+ offset_doc),
 *   suma takich wpłat (bez wpłat z korekt in minus) trafia do offset_amount faktury.
 * Zakupy: kwota w ksef_imported_invoices.offset_amount (+ offset_date, offset_doc), wliczona w paid_amount.
 */

import { correctionPaymentNote } from '@/lib/invoicing/sales-corrections-core'
import { round2 } from '@/lib/utils'

/** Początek notatki wpłaty z korekty („Korekta …”) – taka wpłata to nie kompensata. */
const CORRECTION_PREFIX = correctionPaymentNote('X').slice(0, -1)

/** Czy wpłata sprzedaży jest kompensatą/potrąceniem (a nie zmniejszeniem kwoty korektą). */
export function isOffsetPayment(p: { method?: string | null; note?: string | null; kind?: string | null }): boolean {
  if (p.method !== 'compensation') return false
  if (p.kind === 'retention_release') return true
  return !(p.note ?? '').startsWith(CORRECTION_PREFIX)
}

/** Suma kompensat z listy wpłat. */
export function offsetSum(
  rows: { amount: number | string; method?: string | null; note?: string | null; kind?: string | null }[],
): number {
  return round2(rows.filter(isOffsetPayment).reduce((s, r) => s + Number(r.amount || 0), 0))
}

export interface OffsetInput {
  amount: number
  date: string
  doc: string | null
}

/** Sprawdza dane z okna „Rozliczona kompensatą”. Zwraca błąd (tekst) albo dane. */
export function parseOffset(raw: unknown, maxAmount: number): OffsetInput | 'amount' | 'date' | 'too_much' {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const amount = round2(
    Number(
      String(o.amount ?? '')
        .replace(/\s/g, '')
        .replace(',', '.'),
    ),
  )
  if (!Number.isFinite(amount) || amount <= 0) return 'amount'
  if (amount > round2(maxAmount) + 0.005) return 'too_much'
  const date =
    typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) && !Number.isNaN(Date.parse(o.date))
      ? o.date
      : null
  if (!date) return 'date'
  const doc = typeof o.doc === 'string' && o.doc.trim() ? o.doc.trim().slice(0, 200) : null
  return { amount, date, doc }
}

/** Faktura zakupu po kompensacie: nowa zapłacona kwota, status i kwota kompensat. */
export function purchaseAfterOffset(
  inv: {
    gross_amount: number | string | null
    paid_amount?: number | string | null
    payment_status?: string | null
    offset_amount?: number | string | null
  },
  amount: number,
): { paid_amount: number; payment_status: 'partial' | 'paid'; offset_amount: number } {
  const gross = round2(Number(inv.gross_amount) || 0)
  const before =
    inv.payment_status === 'paid' ? gross : inv.payment_status === 'partial' ? round2(Number(inv.paid_amount) || 0) : 0
  const paid = round2(Math.min(gross, before + amount))
  return {
    paid_amount: paid,
    payment_status: gross > 0 && paid >= gross - 0.005 ? 'paid' : 'partial',
    offset_amount: round2((Number(inv.offset_amount) || 0) + amount),
  }
}

/** Ile zostało do rozliczenia (zakup). */
export function purchaseRemaining(inv: {
  gross_amount: number | string | null
  paid_amount?: number | string | null
  payment_status?: string | null
}): number {
  const gross = round2(Number(inv.gross_amount) || 0)
  if (inv.payment_status === 'paid') return 0
  const paid = inv.payment_status === 'partial' ? round2(Number(inv.paid_amount) || 0) : 0
  return round2(Math.max(0, gross - paid))
}

/** Czy faktura jest rozliczona w całości kompensatą (znaczek „kompensata” zamiast „zapłacona”). */
export function settledByOffset(
  status: string | null | undefined,
  offset: number | null | undefined,
  paid: number | null | undefined,
): boolean {
  const o = Number(offset) || 0
  if (status !== 'paid' || o <= 0.005) return false
  return paid == null || o >= Number(paid) - 0.005
}
