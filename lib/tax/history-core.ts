/**
 * Historia rozliczeń z wyciągów: z przelewów do US/ZUS (i zwrotów nadpłat z US) wylicza,
 * ile zapłacono VAT, PIT-4R, CIT, PIT i ZUS za każdy okres. Okres bierzemy z tytułu przelewu
 * („26M09”, „SIERPIEŃ”), nie z daty zapłaty. Czysta logika, bez bazy.
 */
import { APP_LOCALE } from '@/lib/country'
import { taxPeriod, taxTxKind, titleTaxTypes, type ObligationTaxType } from './match'
import { dueDateFor, dueDayOf } from './due-dates'
import { round2 } from '@/lib/utils'

export type HistoryTaxType = Extract<ObligationTaxType, 'VAT' | 'PIT' | 'PIT4' | 'CIT' | 'ZUS'>

export interface HistoryTx {
  id: string
  amount: number
  booking_date: string
  title: string | null
  counterparty_name: string | null
}

export interface HistoryGroup {
  month: string
  tax_type: HistoryTaxType
  /** Przelewy do urzędu (kwoty dodatnie), także kilka transz za ten sam okres */
  payments: { id: string; amount: number; date: string }[]
  /** Zwroty nadpłat z urzędu (kwoty dodatnie, odejmowane od zapłaconej sumy) */
  refunds: { id: string; amount: number; date: string }[]
  /** Zapłacono netto: przelewy minus zwroty */
  net: number
  /** Ostatni przelew */
  last_date: string
}

/** Typ podatku przelewu do US/ZUS, tylko gdy tytuł mówi to wprost (inaczej null: nie zgadujemy). */
export function historyTaxType(tx: Pick<HistoryTx, 'amount' | 'title' | 'counterparty_name'>): HistoryTaxType | null {
  const kind = taxTxKind(tx)
  if (kind === 'ZUS') return 'ZUS'
  if (kind !== 'podatek') return null
  // Egzekucja, komornik, tytuł wykonawczy: zaległość bez okresu, nie do historii miesięcy
  if (/KOMORNIK|EGZEKUC|\bZ\.\d{6,}/i.test(tx.title ?? '')) return null
  // Najpierw symbol formularza z numerem („PIT-4R”, „VAT-7”, „CIT-8”): tytuł bywa doklejony
  // do opisu banku („PRZELEW US VAT … 26M03 PIT-4R”), więc samo słowo „VAT” nie rozstrzyga
  const t = (tx.title ?? '').toUpperCase()
  const symbols = new Set<HistoryTaxType>()
  if (/VAT[- ]?(7K?|8|9M)\b/.test(t)) symbols.add('VAT')
  if (/CIT[- ]?8\b/.test(t)) symbols.add('CIT')
  if (/PIT[- ]?4R?\b|PIT[- ]?8AR\b/.test(t)) symbols.add('PIT4')
  if (/PIT[- ]?(5L?|36L?|28)\b/.test(t)) symbols.add('PIT')
  if (symbols.size === 1) return [...symbols][0]
  if (symbols.size > 1) return null
  const types = titleTaxTypes(tx.title)
  return types.length === 1 ? types[0] : null
}

/**
 * Zwrot nadpłaty z urzędu skarbowego (wpływ), np. „nadpłata z podatku VAT 9/2025”,
 * „Zwrot z podatku PIT-4/2024 korekta … 8/2024”. Zwraca okres i typ podatku albo null.
 */
export function refundOf(
  tx: Pick<HistoryTx, 'amount' | 'title' | 'counterparty_name'>,
): { month: string; tax_type: HistoryTaxType } | null {
  if (!(tx.amount > 0)) return null
  const who = `${tx.counterparty_name ?? ''} ${tx.title ?? ''}`
  const zus = /\bZUS\b|ZAK[ŁL]AD UBEZPIECZE[ŃN]/i.test(who)
  if (!zus && !/URZ[ĄA]D SKARBOWY|\bUS\b/i.test(who)) return null
  const t = (tx.title ?? '').toUpperCase()
  if (!/NADP[ŁL]AT|ZWROT/.test(t)) return null
  // „PIT-4/2024” to symbol z rokiem, nie okres – usuwamy go przed szukaniem „MM/RRRR”
  const clean = t.replace(/PIT[- ]?4R?\/\d{4}/g, 'PIT4').replace(/PIT[- ]?4R?\b/g, 'PIT4')
  let tax_type: HistoryTaxType | null = null
  if (zus) tax_type = 'ZUS'
  else if (/\bVAT/.test(clean)) tax_type = 'VAT'
  else if (/PIT4|PIT[- ]?8AR/.test(clean)) tax_type = 'PIT4'
  else if (/\bCIT/.test(clean)) tax_type = 'CIT'
  else if (/\bPIT/.test(clean)) tax_type = 'PIT'
  if (!tax_type) return null
  const m = clean.match(/\b(0?[1-9]|1[0-2])\/(20\d{2})\b/) ?? clean.match(/\b(\d{2})M(0[1-9]|1[0-2])\b/)
  if (!m) return null
  const month = m[0].includes('M') ? `20${m[1]}-${m[2]}` : `${m[2]}-${m[1].padStart(2, '0')}`
  return { month, tax_type }
}

/**
 * Grupuje przelewy w okresy i typy. Transze za ten sam okres się sumują, zwroty nadpłat
 * pomniejszają sumę. Pomija okresy z `blocked` (tam rozliczenie wpisała księgowa) i okresy
 * starsze niż `fromMonth`. Zwraca tylko okresy, w których zapłacono netto więcej niż zero.
 */
export function groupTaxHistory(
  txs: HistoryTx[],
  opts: { blocked?: Set<string>; fromMonth?: string; toMonth?: string } = {},
): HistoryGroup[] {
  const groups = new Map<string, HistoryGroup>()
  const get = (month: string, tax_type: HistoryTaxType) => {
    const key = `${month}|${tax_type}`
    if (opts.blocked?.has(key)) return null
    if (opts.fromMonth && month < opts.fromMonth) return null
    if (opts.toMonth && month > opts.toMonth) return null
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { month, tax_type, payments: [], refunds: [], net: 0, last_date: '' }))
    return g
  }
  for (const tx of [...txs].sort((a, b) => a.booking_date.localeCompare(b.booking_date) || a.id.localeCompare(b.id))) {
    const amount = round2(Math.abs(Number(tx.amount)))
    if (!amount) continue
    if (tx.amount < 0) {
      const type = historyTaxType(tx)
      if (!type) continue
      const g = get(taxPeriod(tx).month, type)
      if (!g) continue
      g.payments.push({ id: tx.id, amount, date: tx.booking_date })
      if (tx.booking_date > g.last_date) g.last_date = tx.booking_date
    } else {
      const r = refundOf(tx)
      if (!r) continue
      const g = get(r.month, r.tax_type)
      if (g) g.refunds.push({ id: tx.id, amount, date: tx.booking_date })
    }
  }
  const out: HistoryGroup[] = []
  for (const g of groups.values()) {
    if (!g.payments.length) continue // sam zwrot bez przelewu w wyciągach: nie wiemy, ile zapłacono
    g.net = round2(g.payments.reduce((s, p) => s + p.amount, 0) - g.refunds.reduce((s, r) => s + r.amount, 0))
    if (g.net > 0.005) out.push(g)
  }
  return out.sort((a, b) => a.month.localeCompare(b.month) || a.tax_type.localeCompare(b.tax_type))
}

/** Termin płatności za okres: VAT 25., ZUS 15., pozostałe 20. dnia następnego miesiąca, w dzień wolny – następny roboczy. */
export function nominalDueDate(month: string, type: HistoryTaxType): string {
  return dueDateFor(month, type === 'ZUS' ? 15 : dueDayOf(type), type)
}

const pln = (n: number) => n.toLocaleString(APP_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Opis zobowiązania uzupełnionego z wyciągów (widać go w szczegółach). */
export function historyNote(g: HistoryGroup): string {
  const n = g.payments.length
  const parts = [
    `Uzupełnione z wyciągów bankowych: ${n} ${n === 1 ? 'przelew' : n < 5 ? 'przelewy' : 'przelewów'} (${g.payments.map(p => `${p.date}: ${pln(p.amount)} грн`).join(', ')})`,
  ]
  if (g.refunds.length)
    parts.push(`minus zwrot nadpłaty ${g.refunds.map(r => `${r.date}: ${pln(r.amount)} грн`).join(', ')}`)
  return `${parts.join(', ')}.`
}
