import { isValidAccount } from '@/lib/invoicing/validators'
import { bankForAccount } from './banks'
import { round2 } from '@/lib/utils'

/**
 * Rachunki bankowe firmy i przelewy między nimi — same obliczenia, bez bazy (działa też w przeglądarce).
 *
 *  - numer rachunku: polski NRB (26 cyfr) albo IBAN, ze sprawdzeniem sumy kontrolnej (mod 97),
 *  - rozpoznanie rachunku firmy w operacjach: nazwa kontrahenta = nazwa firmy (np. bank przelewa VAT
 *    z płatności podzielonej na rachunek VAT tej samej firmy, zasilenie innego rachunku firmy),
 *  - oznaczenie przelewów własnych (rachunek kontrahenta jest rachunkiem firmy) i ich parowanie:
 *    wydatek z jednego rachunku + wpływ tej samej kwoty na drugim rachunku (także w innym banku).
 */

export type AccountKind = 'main' | 'additional' | 'vat'
export type TransferKind = 'own' | 'vat' | 'none'

export const KIND_LABEL: Record<AccountKind, string> = { main: 'Główny', additional: 'Dodatkowy', vat: 'Rachunek VAT' }

/** Numer do porównań: 26 cyfr dla rachunków polskich (z „PL” lub bez), IBAN dla zagranicznych, inaczej same cyfry. */
export function accountId(raw: string | null | undefined): string {
  const s = (raw ?? '').replace(/[\s\-']/g, '').toUpperCase()
  if (!s) return ''
  const pl = s.match(/^(?:PL)?(\d{26})$/)
  if (pl) return pl[1]
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return s
  const d = s.replace(/\D/g, '')
  return d.length >= 10 ? d : ''
}

export interface AccountCheck {
  /** numer do zapisu w bazie (26 cyfr albo IBAN) */
  number: string
  valid: boolean
  bank: string | null
  /** komunikat dla użytkownika, gdy numer jest błędny */
  problem: string | null
}

/** Sprawdza numer z wyciągu: długość i suma kontrolna. */
export function checkAccount(raw: string | null | undefined): AccountCheck {
  const number = accountId(raw)
  if (!number) return { number: '', valid: false, bank: null, problem: 'brak numeru rachunku' }
  const isPl = /^\d+$/.test(number)
  if (isPl && number.length !== 26) {
    return { number, valid: false, bank: null, problem: `numer ma ${number.length} cyfr zamiast 26` }
  }
  const valid = isValidAccount(number)
  return {
    number,
    valid,
    bank: bankForAccount(number)?.name ?? null,
    problem: valid ? null : 'błędna suma kontrolna numeru rachunku (literówka albo błąd odczytu)',
  }
}

/**
 * Ostrzeżenie „błędny numer rachunku kontrahenta” na liście operacji: tylko gdy w polu jest coś, co wygląda na rachunek
 * (IBAN albo co najmniej 20 cyfr). Opłata bankowa nie ma kontrahenta z rachunkiem (stoi tam rachunek wewnętrzny banku),
 * a krótkie numery (referencje, karta) nie są rachunkami – wtedy nic nie pokazujemy.
 */
export function counterpartyAccountProblem(
  raw: string | null | undefined,
  opts: { bankFee?: boolean } = {},
): string | null {
  if (!raw || opts.bankFee) return null
  const s = raw.replace(/[\s\-']/g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}/.test(s) && s.replace(/\D/g, '').length < 20) return null
  const c = checkAccount(raw)
  return c.valid ? null : c.problem
}

/** Zapis w grupach: 12 3456 7890 … (polski NRB) albo po 4 znaki (IBAN). */
export function prettyAccount(raw: string | null | undefined): string {
  const a = accountId(raw) || (raw ?? '')
  if (/^\d{26}$/.test(a))
    return (
      a.slice(0, 2) +
      ' ' +
      a
        .slice(2)
        .replace(/(.{4})/g, '$1 ')
        .trim()
    )
  return a.replace(/(.{4})/g, '$1 ').trim()
}

/** Krótka końcówka numeru: …872199 */
export const tailOf = (raw: string | null | undefined) => {
  const a = accountId(raw) || (raw ?? '')
  return a ? `…${a.slice(-6)}` : ''
}

const LEGAL = [
  'spolka z ograniczona odpowiedzialnoscia',
  'spolka komandytowo akcyjna',
  'spolka komandytowa',
  'spolka jawna',
  'spolka akcyjna',
  'spolka cywilna',
  'sp z o o',
  'sp zoo',
  'sp k',
  'sp j',
  's a',
  's c',
]

export function normName(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Rdzeń nazwy firmy (bez formy prawnej i adresu): „KUPCY SPÓŁKA Z O.O.” → „kupcy”. */
export function coreName(name: string | null | undefined): string {
  let n = ` ${normName(name)} `
  for (const l of LEGAL) n = n.replace(` ${l} `, ' | ')
  return n.split('|')[0].trim()
}

/** Czy kontrahent to ta sama firma (nazwa kontrahenta zaczyna się od rdzenia nazwy firmy). */
export function isOwnName(counterparty: string | null | undefined, companyName: string | null | undefined): boolean {
  const core = coreName(companyName)
  if (core.replace(/\s/g, '').length < 4) return false
  const cp = ` ${normName(counterparty)} `
  return cp.startsWith(` ${core} `)
}

/** Tytuł przelewu z podzielonej płatności lub przeksięgowania VAT (formaty /VAT/… i „Kwota VAT:…” z PKO). */
export const VAT_TITLE =
  /\/VAT\/|KWOTA VAT\s*:|PRZEKSI[ĘE]GOWANIE.{0,20}VAT|RACHUN\w* VAT|Z RACHUNKU VAT|NA RACHUNEK VAT/i
export const OWN_TITLE =
  /PRZELEW W[ŁL]ASNY|ZASILENIE|MI[ĘE]DZY RACHUNKAMI|NA RACHUNEK W[ŁL]ASNY|WYP[ŁL]ATA W[ŁL]ASNA|WP[ŁL]ATA W[ŁL]ASNA|PRZEKSI[ĘE]GOWANIE/i

export interface TxForAccounts {
  id: string
  bank_account_id: string | null
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
}

export interface DetectedAccount {
  number: string
  kind: AccountKind
  name: string | null
  count: number
}

/**
 * Rachunki firmy widoczne tylko jako druga strona operacji (np. rachunek VAT, na który bank przenosi VAT
 * z płatności podzielonej, albo rachunek zasilany przelewem własnym). Pomija znane i odrzucone numery.
 */
export function detectOwnAccounts(
  txs: TxForAccounts[],
  companyName: string | null | undefined,
  known: Set<string>,
): DetectedAccount[] {
  const by = new Map<string, { vat: number; n: number; name: string | null }>()
  for (const t of txs) {
    if (!isOwnName(t.counterparty_name, companyName)) continue
    const c = checkAccount(t.counterparty_account)
    if (!c.valid || known.has(c.number)) continue
    const e = by.get(c.number) ?? { vat: 0, n: 0, name: t.counterparty_name }
    e.n++
    if (VAT_TITLE.test(t.title ?? '')) e.vat++
    by.set(c.number, e)
  }
  return [...by.entries()].map(([number, e]) => ({
    number,
    kind: e.vat / e.n >= 0.5 ? 'vat' : 'additional',
    name: e.vat / e.n >= 0.5 ? 'Rachunek VAT' : null,
    count: e.n,
  }))
}

export interface OwnAccount {
  id: string
  account_number: string
  kind: AccountKind
}

export interface TxTransferState extends TxForAccounts {
  transfer_kind: TransferKind | null
  transfer_manual: boolean
  counter_account_id: string | null
  paired_tx_id: string | null
  /** kwota już powiązana z fakturą — takiej operacji automat nie oznacza jako przelew własny */
  matched_amount?: number
  /** do kontroli salda (szukanie zdublowanych operacji) */
  bank_ref?: string | null
  import_id?: string | null
}

export interface TransferUpdate {
  id: string
  transfer_kind: TransferKind | null
  counter_account_id: string | null
  paired_tx_id: string | null
}

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
/** Druga strona przelewu może być zaksięgowana do 3 dni później (inny bank, weekend, Elixir). */
export const PAIR_DAYS = 3

/**
 * Oznacza przelewy między rachunkami firmy i paruje obie strony.
 *  1. Operacja, której rachunek kontrahenta jest rachunkiem firmy (innym niż własny) → przelew własny,
 *     a gdy po którejkolwiek stronie jest rachunek VAT → przeksięgowanie VAT.
 *  2. Para: wydatek z rachunku A i wpływ tej samej kwoty i waluty na rachunku B, do 3 dni różnicy,
 *     gdy co najmniej jedna strona wskazuje drugi rachunek numerem (albo obie mają tytuł przelewu własnego).
 * Oznaczeń ręcznych (transfer_manual) nie zmienia, a operacji już rozliczonych z fakturą nie oznacza. Zwraca tylko operacje, których stan się zmienia.
 */
export function computeTransfers(txs: TxTransferState[], accounts: OwnAccount[]): TransferUpdate[] {
  const byNumber = new Map(accounts.map(a => [accountId(a.account_number), a]))
  const byId = new Map(accounts.map(a => [a.id, a]))
  const next = new Map<string, TransferUpdate>()

  for (const t of txs) {
    if (t.transfer_manual) {
      next.set(t.id, {
        id: t.id,
        transfer_kind: t.transfer_kind,
        counter_account_id: t.counter_account_id,
        paired_tx_id: null,
      })
      continue
    }
    const counter = byNumber.get(accountId(t.counterparty_account))
    const own = t.bank_account_id ? byId.get(t.bank_account_id) : undefined
    if (counter && counter.id !== t.bank_account_id && !((t.matched_amount ?? 0) > 0)) {
      const vat = counter.kind === 'vat' || own?.kind === 'vat'
      next.set(t.id, {
        id: t.id,
        transfer_kind: vat ? 'vat' : 'own',
        counter_account_id: counter.id,
        paired_tx_id: null,
      })
    } else next.set(t.id, { id: t.id, transfer_kind: null, counter_account_id: null, paired_tx_id: null })
  }

  // Parowanie: najpierw pewne (numer wskazuje dokładnie ten rachunek), potem po samym tytule
  const amountKey = (t: TxTransferState) => `${t.currency.toUpperCase()}|${Math.abs(round2(t.amount)).toFixed(2)}`
  const outs = txs
    .filter(t => t.amount < 0 && t.bank_account_id)
    .sort((a, b) => a.booking_date.localeCompare(b.booking_date))
  const insBy = new Map<string, TxTransferState[]>()
  for (const t of txs)
    if (t.amount > 0 && t.bank_account_id)
      (insBy.get(amountKey(t)) ?? insBy.set(amountKey(t), []).get(amountKey(t))!).push(t)
  const used = new Set<string>()
  const counterOf = (t: TxTransferState) => next.get(t.id)?.counter_account_id ?? null
  const looksOwn = (t: TxTransferState) => {
    const k = next.get(t.id)?.transfer_kind
    return k === 'own' || k === 'vat' || OWN_TITLE.test(t.title ?? '')
  }
  const blocked = (t: TxTransferState) =>
    (t.transfer_manual && t.transfer_kind === 'none') || (!t.transfer_manual && (t.matched_amount ?? 0) > 0)

  for (const pass of [1, 2] as const) {
    for (const o of outs) {
      if (used.has(o.id) || blocked(o)) continue
      let best: TxTransferState | null = null
      let bestDays = Infinity
      for (const i of insBy.get(amountKey(o)) ?? []) {
        if (used.has(i.id) || blocked(i) || i.bank_account_id === o.bank_account_id) continue
        const d = days(i.booking_date, o.booking_date)
        if (d > PAIR_DAYS) continue
        const co = counterOf(o)
        const ci = counterOf(i)
        const ok =
          pass === 1
            ? co === i.bank_account_id || ci === o.bank_account_id
            : looksOwn(o) && looksOwn(i) && (!co || co === i.bank_account_id) && (!ci || ci === o.bank_account_id)
        if (ok && d < bestDays) {
          best = i
          bestDays = d
        }
      }
      if (!best) continue
      used.add(o.id)
      used.add(best.id)
      const oAcc = byId.get(o.bank_account_id!)
      const iAcc = byId.get(best.bank_account_id!)
      const kind: TransferKind = oAcc?.kind === 'vat' || iAcc?.kind === 'vat' ? 'vat' : 'own'
      const keepKind = (t: TxTransferState) => (t.transfer_manual ? t.transfer_kind : kind)
      next.set(o.id, {
        id: o.id,
        transfer_kind: keepKind(o),
        counter_account_id: best.bank_account_id,
        paired_tx_id: best.id,
      })
      next.set(best.id, {
        id: best.id,
        transfer_kind: keepKind(best),
        counter_account_id: o.bank_account_id,
        paired_tx_id: o.id,
      })
    }
  }

  return txs.flatMap(t => {
    const u = next.get(t.id)!
    const same =
      (t.transfer_kind ?? null) === u.transfer_kind &&
      (t.counter_account_id ?? null) === u.counter_account_id &&
      (t.paired_tx_id ?? null) === u.paired_tx_id
    return same ? [] : [u]
  })
}

/** Opis operacji przelewu własnego dla listy: „z: Główny …2199 → na: Rachunek VAT …2249”. */
export function transferLabel(kind: TransferKind | null | undefined): string | null {
  if (kind === 'vat') return 'przeksięgowanie VAT'
  if (kind === 'own') return 'przelew własny'
  return null
}

// ---------------------------------------------------------------- netto / VAT / brutto

export interface InvoiceTotals {
  net: number
  vat: number
  gross: number
}

export interface Breakdown {
  net: number
  vat: number
  gross: number
}

/**
 * Część zapłaty przypadająca na netto i VAT faktury (proporcjonalnie do brutto).
 * Przy płatności podzielonej, gdy z tego rachunku poszło samo netto (VAT z rachunku VAT), VAT = 0.
 */
export function splitPayment(paid: number, inv: InvoiceTotals, opts: { splitPayment?: boolean } = {}): Breakdown {
  const p = round2(Math.abs(paid))
  const gross = Math.abs(inv.gross)
  if (!(gross > 0)) return { net: p, vat: 0, gross: p }
  if (opts.splitPayment && Math.abs(p - round2(gross - Math.abs(inv.vat))) < 0.01) return { net: p, vat: 0, gross: p }
  const vat = round2((p * Math.abs(inv.vat)) / gross)
  return { net: round2(p - vat), vat, gross: p }
}

/** Kwota VAT z tytułu przelewu w płatności podzielonej: „Kwota VAT:1472,00” (PKO) albo „/VAT/1472,00/”. */
export function vatFromTitle(title: string | null | undefined): number | null {
  const m = (title ?? '').match(/KWOTA VAT\s*:\s*([\d\s]+(?:[.,]\d{1,2})?)|\/VAT\/\s*([\d\s]+(?:[.,]\d{1,2})?)/i)
  if (!m) return null
  const v = Number((m[1] ?? m[2]).replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(v) && v > 0 ? round2(v) : null
}
