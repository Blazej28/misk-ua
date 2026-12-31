/**
 * Zwroty wydatków pracownikom — część bez bazy danych (używana na serwerze i w przeglądarce).
 *
 * Komu zwrócić (ksef_imported_invoices.refund_to):
 *  - 'u:<id>' — osoba z zespołu firmy (konto w aplikacji),
 *  - 'e:<uuid>' — pracownik z Kadr (employees),
 *  - 'w:<uuid>' — osoba z kartoteki Kadr (attendance_workers, listy obecności),
 *  - 'p:<uuid>' — osoba dodana tylko do zwrotów (expense_refund_payees), gdy dodający nie ma dostępu do Kadr,
 *  - NULL — domyślnie osoba, która przesłała dokument (submitted_by), np. zdjęcie paragonu z WhatsAppa.
 */

import { round2 } from '@/lib/utils'

export const PERSON_KEY_RE = /^[uewp]:[A-Za-z0-9_-]{1,64}$/

export interface RefundPerson {
  key: string
  name: string
  /** 'team' = konto w aplikacji, 'hr' = pracownik z Kadr, 'other' = osoba dodana tylko do zwrotów */
  source: 'team' | 'hr' | 'other'
  email?: string | null
  phone?: string | null
}

export interface RefundPayee {
  name: string
  bank_account: string | null
  email: string | null
  phone: string | null
  /** Numer jest zapisany, ale ta osoba go nie widzi */
  account_hidden?: boolean
}

export interface RefundInvoice {
  id: string
  invoice_number: string
  issue_date: string | null
  seller_name: string | null
  /** Kwota zwrotu w złotych (faktura w USD / EUR przeliczona po kursie NBP z faktury) */
  gross_amount: number
  currency: string | null
  /** Kwota w walucie faktury, gdy to nie PLN (np. 63,35 USD) */
  orig_amount?: number | null
  refund_status: string
  refunded_at: string | null
  /** true = osoba wybrana ręcznie; false = domyślnie ta, która przesłała dokument */
  chosen: boolean
}

export interface RefundGroup {
  /** null = nie wiadomo komu (brak osoby, która przesłała, i brak wyboru) */
  key: string | null
  name: string
  payee: RefundPayee | null
  /** Do zwrotu: brak płatności na wyciągu */
  due: number
  /** Brak wyciągu za ten dzień — domniemany zwrot, czeka na wyciąg */
  pending: number
  refunded: number
  invoices: RefundInvoice[]
}

/** Osoba, której należy się zwrot: wybrana ręcznie albo ta, która przesłała dokument. */
export function payeeKeyOf(inv: { refund_to?: string | null; submitted_by?: string | null }): string | null {
  if (inv.refund_to) return inv.refund_to
  return inv.submitted_by ? `u:${inv.submitted_by}` : null
}

/** Tytuł przelewu zwrotu: „Zwrot wydatków 11.2026: FV 1/11, PAR 2…” (Elixir utnie do 4×35 znaków). */
export function refundTitle(
  invoices: { invoice_number: string; issue_date: string | null }[],
  month?: string | null,
): string {
  const m = month && /^\d{4}-\d{2}$/.test(month) ? `${month.slice(5)}.${month.slice(0, 4)}` : null
  const nums = invoices.map(i => i.invoice_number).filter(Boolean)
  const head = `Zwrot wydatkow${m ? ` ${m}` : ''}`
  return nums.length > 4 ? `${head} - ${nums.length} dokumentow: ${nums.join(', ')}` : `${head}: ${nums.join(', ')}`
}

/** Miesiące do wyboru w zestawieniu: bieżący i 11 wcześniejszych (YYYY-MM). */
export function lastMonths(n = 12, from = new Date()): string[] {
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    const d = new Date(from.getFullYear(), from.getMonth() - i, 1)
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
  }
  return out
}
