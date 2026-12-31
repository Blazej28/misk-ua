/**
 * Wycena bilansowa rozrachunków walutowych (art. 30 ust. 1 ustawy o rachunkowości):
 * nierozliczone na dzień bilansowy należności (201) i zobowiązania (202) w walutach obcych wycenia się
 * po kursie średnim НБУ z tego dnia (ostatni ogłoszony do 31.12 włącznie).
 * Różnica do wartości w księgach (kurs z faktury):
 *  - należność zyskała / zobowiązanie straciło na wartości → przychody finansowe (750-WYC),
 *  - należność straciła / zobowiązanie zyskało → koszty finansowe (751-WYC).
 * Różnice z wyceny są niezrealizowane, więc nie są przychodem ani kosztem podatkowym (art. 15a ustawy o CIT):
 * konta mają znaczniki NPNP / NKUP. Wycenę odwraca się 1 stycznia następnego roku (dowód odwrotny),
 * żeby zapłata rozliczyła się po kursie z faktury i dała właściwą różnicę zrealizowaną.
 * Bez zależności serwerowych.
 */

import { round2 } from '@/lib/utils'
import type { GlEntryInput, GlLineInput } from './auto'

export const FX_GAIN_ACCOUNT = '750-WYC'
export const FX_LOSS_ACCOUNT = '751-WYC'
export const FX_ACCOUNTS = [
  {
    number: FX_GAIN_ACCOUNT,
    name: 'Dodatnie różnice kursowe z wyceny bilansowej',
    type: 'wynikowe',
    pl_position: 'G',
    tax_flag: 'npnp',
  },
  {
    number: FX_LOSS_ACCOUNT,
    name: 'Ujemne różnice kursowe z wyceny bilansowej',
    type: 'wynikowe',
    pl_position: 'H',
    tax_flag: 'nkup',
  },
] as const

export interface FxOpenItem {
  kind: 'receivable' | 'payable'
  doc: string
  date: string
  nip: string | null
  name: string | null
  currency: string
  /** pozostało do zapłaty w walucie na dzień bilansowy */
  remaining: number
  /** kurs, po którym faktura jest w księgach */
  bookRate: number
}

export interface FxValuationRow extends FxOpenItem {
  account: '201' | '202'
  bookValue: number
  rate: number | null
  rateDate: string | null
  rateTable: string | null
  value: number | null
  /** dodatnia = przychód finansowy, ujemna = koszt finansowy */
  diff: number
}

export interface FxRate {
  rate: number
  date: string
  table: string
}

export function fxValuation(items: FxOpenItem[], rates: Record<string, FxRate | undefined>): FxValuationRow[] {
  return items
    .filter(i => Math.abs(i.remaining) >= 0.01 && i.currency && i.currency !== 'UAH')
    .map(i => {
      const r = rates[i.currency]
      const bookValue = round2(i.remaining * i.bookRate)
      const value = r ? round2(i.remaining * r.rate) : null
      const delta = value == null ? 0 : round2(value - bookValue)
      return {
        ...i,
        account: i.kind === 'receivable' ? ('201' as const) : ('202' as const),
        bookValue,
        rate: r?.rate ?? null,
        rateDate: r?.date ?? null,
        rateTable: r?.table ?? null,
        value,
        // należność: wzrost wartości = zysk; zobowiązanie: wzrost wartości = strata
        diff: i.kind === 'receivable' ? delta : -delta,
      }
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.date.localeCompare(b.date) || a.doc.localeCompare(b.doc))
}

/** Dowód PK wyceny na 31.12 i dowód odwrotny na 1.01 następnego roku. */
export function fxValuationEntries(rows: FxValuationRow[], year: number): GlEntryInput[] {
  const used = rows.filter(r => Math.abs(r.diff) >= 0.01)
  if (!used.length) return []
  const lines: GlLineInput[] = []
  let gain = 0
  let loss = 0
  for (const r of used) {
    // diff > 0: Wn 201 / Ma 750 (należność) albo Wn 202 / Ma 750 (zobowiązanie zmalało)
    const side: 'Wn' | 'Ma' = r.diff > 0 ? 'Wn' : 'Ma'
    lines.push({
      account_number: r.account,
      side,
      amount: Math.abs(r.diff),
      description: `Wycena ${r.remaining.toFixed(2)} ${r.currency}: kurs ${r.bookRate} → ${r.rate} (${r.rateTable ?? ''})`,
      counterparty_nip: r.nip,
      counterparty_name: r.name,
      settlement_doc: r.doc,
    })
    if (r.diff > 0) gain += r.diff
    else loss -= r.diff
  }
  gain = round2(gain)
  loss = round2(loss)
  if (gain > 0) lines.push({ account_number: FX_GAIN_ACCOUNT, side: 'Ma', amount: gain })
  if (loss > 0) lines.push({ account_number: FX_LOSS_ACCOUNT, side: 'Wn', amount: loss })
  const val: GlEntryInput = {
    journal: 'PK',
    doc_number: `WYC-WAL/${year}`,
    doc_date: `${year}-12-31`,
    booking_date: `${year}-12-31`,
    description: 'Wycena bilansowa rozrachunków walutowych (kurs średni НБУ z dnia bilansowego)',
    source_key: `fx-val:${year}`,
    lines,
  }
  const rev: GlEntryInput = {
    ...val,
    doc_number: `WYC-WAL/${year}/ODWR`,
    doc_date: `${year + 1}-01-01`,
    booking_date: `${year + 1}-01-01`,
    description: `Odwrócenie wyceny bilansowej rozrachunków walutowych na 31.12.${year}`,
    source_key: `fx-val-rev:${year}`,
    lines: lines.map(l => ({ ...l, side: l.side === 'Wn' ? 'Ma' : 'Wn' })),
  }
  return [val, rev]
}
