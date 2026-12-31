/**
 * Plik MT940 (wyciąg bankowy) z operacji zapisanych w MiSK – dla księgowej, gdy firma ma połączony bank
 * albo wgrane wyciągi. Układ jak w polskich bankach (ZBP): :20: :25: :28C: :60F: (:61: :86:)… :62F: :64:,
 * pole :86: w podpolach ~00 (rodzaj), ~20–~25 (tytuł), ~32–~33 (kontrahent), ~38 (rachunek kontrahenta).
 * Kodowanie pliku: Windows-1250 (toCp1250), końce linii CRLF – tak czytają go programy księgowe.
 */

import { round2 } from '@/lib/utils'

export interface Mt940Tx {
  booking_date: string
  amount: number
  currency: string
  counterparty_name: string | null
  counterparty_account: string | null
  title: string | null
  bank_ref: string | null
}

export interface Mt940Input {
  /** Numer rachunku (26 cyfr albo IBAN z PL) */
  account: string
  currency: string
  /** Okres wyciągu (RRRR-MM-DD) */
  from: string
  to: string
  /** Saldo na początek okresu (przed pierwszą operacją) */
  opening: number
  transactions: Mt940Tx[]
  /** Numer wyciągu (np. miesiąc), do pola :28C: */
  number?: number
  /** Znacznik czasu do pola :20: (domyślnie teraz) */
  reference?: string
}

/** 2026-11-05 → 261105 */
const yymmdd = (iso: string) => iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10)

/** 1234.5 → 1234,50 (bez znaku, bez separatora tysięcy) */
export const mtAmount = (n: number) => Math.abs(round2(n)).toFixed(2).replace('.', ',')

/** Rachunek do :25: i ~38: IBAN z PL (bez spacji) albo to, co podano. */
export function mtAccount(raw: string | null | undefined): string {
  const s = (raw ?? '').replace(/[\s-]/g, '').toUpperCase()
  if (/^\d{26}$/.test(s)) return `PL${s}`
  return s
}

/** Tekst do podpola: bez znaków sterujących i separatorów MT940, pojedyncze spacje. */
function clean(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/[~^<\r\n\t]/g, ' ')
    .replace(/[^\x20-\x7E -ſ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Tekst w kawałkach po `size` znaków, najwyżej `max` kawałków. */
function chunks(s: string, size: number, max: number): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length && out.length < max; i += size) out.push(s.slice(i, i + size))
  return out
}

const balance = (tag: string, date: string, currency: string, amount: number) =>
  `:${tag}:${round2(amount) < 0 ? 'D' : 'C'}${yymmdd(date)}${currency}${mtAmount(amount)}`

/** Pole :86: z podpolami ~00 ~20–~25 ~32 ~33 ~38 – każde podpole w osobnej linii. */
function field86(t: Mt940Tx): string[] {
  const lines = [
    `:86:${t.amount < 0 ? '020' : '051'}`,
    `~00${t.amount < 0 ? 'PRZELEW WYCHODZACY' : 'PRZELEW PRZYCHODZACY'}`,
  ]
  chunks(clean(t.title) || '-', 27, 6).forEach((c, i) => lines.push(`~${20 + i}${c}`))
  const name = clean(t.counterparty_name)
  if (name) chunks(name, 27, 2).forEach((c, i) => lines.push(`~${32 + i}${c}`))
  const acc = mtAccount(t.counterparty_account)
  if (acc) lines.push(`~38${acc}`)
  return lines
}

/** Treść pliku MT940 (jeden wyciąg za okres). Operacje sortowane po dacie. */
export function buildMt940(p: Mt940Input): string {
  const txs = [...p.transactions].sort((a, b) => a.booking_date.localeCompare(b.booking_date))
  const closing = round2(p.opening + txs.reduce((s, t) => s + t.amount, 0))
  const ref = (p.reference ?? new Date().toISOString().replace(/\D/g, '').slice(0, 14)).slice(0, 16)
  const lines: string[] = [
    `:20:${ref}`,
    `:25:/${mtAccount(p.account)}`,
    `:28C:${String(p.number ?? 1).padStart(5, '0')}`,
    balance('60F', p.from, p.currency, p.opening),
  ]
  for (const t of txs) {
    const ref16 = clean(t.bank_ref)
      .replace(/[^A-Za-z0-9]/g, '')
      .slice(0, 16)
    lines.push(
      `:61:${yymmdd(t.booking_date)}${t.booking_date.slice(5, 7)}${t.booking_date.slice(8, 10)}${t.amount < 0 ? 'D' : 'C'}${mtAmount(t.amount)}NTRFNONREF${ref16 ? `//${ref16}` : ''}`,
    )
    lines.push(...field86(t))
  }
  lines.push(balance('62F', p.to, p.currency, closing), balance('64', p.to, p.currency, closing), '-')
  return lines.join('\r\n') + '\r\n'
}

/**
 * Saldo na początek okresu, wyliczone wstecz od salda z banku:
 *  saldo(from) = saldo z banku − suma operacji od `from` do dnia salda (włącznie).
 * Zwraca null, gdy nie znamy salda z banku.
 */
export function openingFromBankBalance(
  bankBalance: number | null | undefined,
  txsFromPeriodStart: { amount: number }[],
): number | null {
  if (bankBalance == null || !Number.isFinite(Number(bankBalance))) return null
  return round2(Number(bankBalance) - txsFromPeriodStart.reduce((s, t) => s + Number(t.amount), 0))
}
