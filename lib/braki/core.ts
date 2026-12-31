import { APP_LOCALE, CURRENCY_SYMBOL } from '@/lib/country'

/** Lista braków: dokumenty, o które księgowa prosi klienta za miesiąc (tabela missing_requests, skrypt 347). */

export type MissingKind = 'cost_invoice' | 'sales_invoice' | 'bank_statement' | 'other'
export type MissingStatus = 'open' | 'delivered' | 'not_needed' | 'cancelled'

export interface MissingItem {
  id: string
  company_id: string
  month: string
  kind: MissingKind
  description: string
  amount: number | null
  op_date: string | null
  counterparty: string | null
  bank_tx_id: string | null
  status: MissingStatus
  client_note: string | null
  created_at: string
  sent_at: string | null
  resolved_at: string | null
}

export const MISSING_KINDS: { value: MissingKind; label: string }[] = [
  { value: 'cost_invoice', label: 'Рахунок постачальника / чек' },
  { value: 'sales_invoice', label: 'Рахунок клієнту' },
  { value: 'bank_statement', label: 'Банківська виписка' },
  { value: 'other', label: 'Інший документ' },
]

export const MISSING_STATUS_LABEL: Record<MissingStatus, string> = {
  open: 'очікує клієнта',
  delivered: 'отримано',
  not_needed: 'клієнт: не потрібно',
  cancelled: 'видалено',
}

export const isMissingKind = (v: unknown): v is MissingKind => MISSING_KINDS.some(k => k.value === v)
export const isMissingStatus = (v: unknown): v is MissingStatus =>
  v === 'open' || v === 'delivered' || v === 'not_needed' || v === 'cancelled'

const pln = (n: number) =>
  `${Math.abs(n).toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\s/g, ' ')} ${CURRENCY_SYMBOL}`
const plDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

/** Jedna linijka pozycji (lista u klienta i wiadomość). */
export function missingLine(i: Pick<MissingItem, 'kind' | 'description' | 'amount' | 'op_date' | 'counterparty'>) {
  const kind = MISSING_KINDS.find(k => k.value === i.kind)?.label ?? 'Документ'
  const bits = [i.counterparty, i.op_date ? plDate(i.op_date) : null, i.amount != null ? pln(Number(i.amount)) : null]
    .filter(Boolean)
    .join(', ')
  return `${kind}: ${i.description}${bits ? ` (${bits})` : ''}`
}

/** Opis pozycji z operacji bankowej bez pokrycia. */
export function itemFromBankTx(tx: {
  id: string
  booking_date: string
  amount: number
  counterparty_name: string | null
  title: string | null
}) {
  const out = Number(tx.amount) < 0
  return {
    kind: (out ? 'cost_invoice' : 'sales_invoice') as MissingKind,
    description: out
      ? `рахунок до витрати з рахунку${tx.title ? ` – „${tx.title.slice(0, 120)}”` : ''}`
      : `рахунок клієнту до надходження${tx.title ? ` – „${tx.title.slice(0, 120)}”` : ''}`,
    amount: Math.abs(Number(tx.amount)),
    op_date: tx.booking_date?.slice(0, 10) ?? null,
    counterparty: tx.counterparty_name?.slice(0, 200) ?? null,
    bank_tx_id: tx.id,
  }
}

/** Wiadomość do klienta z otwartymi pozycjami. */
export function missingMessage(items: MissingItem[], monthLabel: string) {
  return {
    subject: `Документи, яких бракує за ${monthLabel}`,
    body: [
      'Добрий день!',
      '',
      `Щоб закрити ${monthLabel}, нам ще бракує:`,
      ...items.map(i => `• ${missingLine(i)}`),
      '',
      'Усе можна зробити в одному місці: Панель клієнта → «Що нам від вас потрібно» (/client/potrzebujemy). Біля кожної позиції натисніть «Завантажити файл» або «Немає / не потрібно» з коротким поясненням. Документ можна також надіслати у WhatsApp.',
    ].join('\n'),
  }
}
