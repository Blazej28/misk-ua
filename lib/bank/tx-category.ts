import { noInvoiceReason } from './purchase-rank'
import { CATEGORY_WORDS } from './tx-category-texts'
import type { HistoryTx } from './history-groups'

/**
 * Kategorie operacji w „Historii rachunku” (ikonka i kolor przy każdej operacji + filtr).
 * Kolejność: opis klienta dla księgowej (np. typ „Zwrot”, „Prywatne”) → przelew własny → podatki/ZUS
 * → wynagrodzenia → zwrot → opłata bankowa → gotówka → faktura (dostawca / klient) → honorarium → karta → inne.
 * Same obliczenia (bez bazy), wspólne dla PL/SK/UA; słowa z tytułów są w pliku krajowym tx-category-texts.ts.
 */
export type TxCategory =
  | 'transfer'
  | 'tax'
  | 'salary'
  | 'fee'
  | 'supplier'
  | 'customer'
  | 'refund'
  | 'wrong_payment'
  | 'private'
  | 'deposit'
  | 'bank_fee'
  | 'cash'
  | 'card'
  | 'other_in'
  | 'other_out'

/** Kolejność chipów w filtrze. */
export const CATEGORY_ORDER: TxCategory[] = [
  'customer',
  'supplier',
  'salary',
  'fee',
  'tax',
  'refund',
  'wrong_payment',
  'private',
  'deposit',
  'card',
  'cash',
  'bank_fee',
  'transfer',
  'other_in',
  'other_out',
]

/** Typy opisu (lib/comments/tags.ts), które same są kategorią. */
const TAG_CATEGORY: Record<string, TxCategory> = {
  refund: 'refund',
  wrong_payment: 'wrong_payment',
  private: 'private',
  deposit: 'deposit',
  bank_fee: 'bank_fee',
}

type Tx = Pick<HistoryTx, 'amount' | 'title' | 'counterparty_name' | 'transfer_kind' | 'payments'> & {
  transfer_kind?: string | null
}

export function txCategory(tx: Tx, noteTag?: string | null): TxCategory {
  if (noteTag && TAG_CATEGORY[noteTag]) return TAG_CATEGORY[noteTag]
  if (tx.transfer_kind === 'own' || tx.transfer_kind === 'vat') return 'transfer'
  const title = tx.title ?? ''
  const text = `${tx.counterparty_name ?? ''} ${title}`
  const reason = noInvoiceReason(tx)
  if (reason === 'ZUS' || reason === 'podatek' || reason === 'rachunek VAT')
    return reason === 'rachunek VAT' ? 'transfer' : 'tax'
  if (reason === 'przelew własny') return 'transfer'
  if (CATEGORY_WORDS.tax?.test(text)) return 'tax'
  if (reason === 'wynagrodzenie' && !CATEGORY_WORDS.fee.test(title)) return 'salary'
  if (CATEGORY_WORDS.salary.test(title)) return 'salary'
  if (CATEGORY_WORDS.refund.test(title)) return 'refund'
  if (reason === 'opłata bankowa') return 'bank_fee'
  if (CATEGORY_WORDS.cash.test(text)) return 'cash'
  const pays = tx.payments ?? []
  if (pays.length) return pays.some(p => p.purchase) || tx.amount < 0 ? 'supplier' : 'customer'
  if (CATEGORY_WORDS.fee.test(title) || reason === 'wynagrodzenie') return 'fee'
  if (CATEGORY_WORDS.invoice.test(title)) return tx.amount < 0 ? 'supplier' : 'customer'
  if (tx.amount < 0 && CATEGORY_WORDS.card.test(title)) return 'card'
  return tx.amount < 0 ? 'other_out' : 'other_in'
}
