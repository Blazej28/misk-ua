import { HOME_CURRENCY } from '@/lib/country'
import type { ParsedTx } from '@/lib/bank/parse'
import type { EbAccountRef, EbBalance, EbTransaction } from './client'

/**
 * Zamiana danych z Enable Banking na format modułu wyciągów (ParsedTx), bez bazy – testowalne.
 * Kwota: dodatnia = wpływ (CRDT), ujemna = wydatek (DBIT). Kontrahent: przy wpływie nadawca (debtor),
 * przy wydatku odbiorca (creditor). Tytuł: remittance_information połączone spacją.
 */

export const accountRefNumber = (r: EbAccountRef | null | undefined): string | null => {
  const v = (r?.iban || r?.other?.identification || '').replace(/\s/g, '')
  return v || null
}

export function mapTransaction(t: EbTransaction): ParsedTx | null {
  const amount = Number(t.transaction_amount?.amount)
  if (!Number.isFinite(amount) || amount === 0) return null
  const date = t.booking_date || t.value_date || t.transaction_date
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null
  const incoming = t.credit_debit_indicator === 'CRDT'
  const signed = Math.round(Math.abs(amount) * 100) / 100
  const party = incoming ? t.debtor : t.creditor
  const partyAcc = incoming ? t.debtor_account : t.creditor_account
  const title =
    [...(t.remittance_information ?? []), t.note ?? '']
      .map(s => s.trim())
      .filter(Boolean)
      .join(' ') || null
  return {
    booking_date: date.slice(0, 10),
    amount: incoming ? signed : -signed,
    currency: (t.transaction_amount.currency || HOME_CURRENCY).toUpperCase(),
    counterparty_name: party?.name?.trim() || null,
    counterparty_account: accountRefNumber(partyAcc),
    title,
    bank_ref: (t.entry_reference || t.transaction_id || t.reference_number || '').trim() || null,
  }
}

/** Tylko zaksięgowane operacje (BOOK) trafiają do wyciągów – oczekujące mogą się jeszcze zmienić. */
export function bookedTransactions(list: EbTransaction[]): ParsedTx[] {
  return list
    .filter(t => !t.status || t.status === 'BOOK')
    .map(mapTransaction)
    .filter((t): t is ParsedTx => !!t)
    .sort((a, b) => a.booking_date.localeCompare(b.booking_date))
}

/** Suma operacji oczekujących (PDNG – blokady kart), ujemna przy wydatkach. */
export function pendingSum(list: EbTransaction[]): number {
  let sum = 0
  for (const t of list) {
    if (t.status !== 'PDNG') continue
    const m = mapTransaction(t)
    if (m) sum += m.amount
  }
  return Math.round(sum * 100) / 100
}

/**
 * Saldo księgowe do kontroli z sumą operacji w MiSK: saldo księgowe z banku (ITBD/CLBD), a gdy bank podaje tylko
 * dostępne środki – dostępne minus operacje oczekujące (blokada karty 180 zł obniża dostępne środki, a w wyciągu jej jeszcze nie ma).
 */
export function bookedBalance(list: EbBalance[], pending: number): number | null {
  for (const t of ['ITBD', 'CLBD']) {
    const b = list.find(x => x.balance_type === t)
    if (b && Number.isFinite(Number(b.balance_amount?.amount))) return Number(b.balance_amount.amount)
  }
  const b = pickBalance(list)
  if (!b || !Number.isFinite(Number(b.balance_amount?.amount))) return null
  return Math.round((Number(b.balance_amount.amount) - pending) * 100) / 100
}

/** Saldo do pokazania: najpierw dostępne (ITAV/CLAV), potem księgowe (ITBD/CLBD), potem cokolwiek. */
const BALANCE_ORDER = ['ITAV', 'CLAV', 'XPCD', 'ITBD', 'CLBD', 'OPAV', 'OPBD', 'PRCD']
export function pickBalance(list: EbBalance[]): EbBalance | null {
  if (!list.length) return null
  return [...list].sort((a, b) => rankB(a.balance_type) - rankB(b.balance_type))[0]
}
function rankB(t: string) {
  const i = BALANCE_ORDER.indexOf(t)
  return i === -1 ? BALANCE_ORDER.length : i
}

/** Dni do wygaśnięcia zgody (ujemne = wygasła). */
export function daysLeft(validUntil: string | null | undefined, now = Date.now()): number | null {
  if (!validUntil) return null
  const t = Date.parse(validUntil)
  if (!Number.isFinite(t)) return null
  return Math.floor((t - now) / 86_400_000)
}

/** Od kiedy pobierać transakcje: przy pierwszej synchronizacji jak najdalej wstecz (bank i tak przytnie), potem z zakładką. */
export function syncFrom(
  lastTxDate: string | null | undefined,
  now = new Date(),
  opts: { firstDays?: number; overlapDays?: number } = {},
): string {
  const d = new Date(now)
  if (lastTxDate) {
    const from = new Date(Date.parse(lastTxDate) - (opts.overlapDays ?? 10) * 86_400_000)
    return from.toISOString().slice(0, 10)
  }
  d.setUTCDate(d.getUTCDate() - (opts.firstDays ?? 730))
  return d.toISOString().slice(0, 10)
}
