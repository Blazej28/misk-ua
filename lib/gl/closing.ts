/**
 * Zamknięcie roku obrotowego: przeksięgowanie kont wynikowych na 860 (dziennik ZAM)
 * i bilans otwarcia następnego roku (dziennik BO) z sald kont bilansowych —
 * konta rozrachunkowe przenoszone po dokumentach, wynik (860 i niezamknięte wynikowe) na 820.
 * Bez importów serwerowych.
 */

import type { GlEntryInput, GlLineInput } from './auto'
import type { GlAccountRow, LedgerLine } from './ledger'
import { synthetic } from './chart'
import { settlementItems } from './settlements'
import { round2 } from '@/lib/utils'

function saldos(lines: LedgerLine[]) {
  const m = new Map<string, number>()
  for (const l of lines)
    m.set(l.account_number, (m.get(l.account_number) ?? 0) + (l.side === 'Wn' ? l.amount : -l.amount))
  return m
}

const finder = (accounts: GlAccountRow[]) => {
  const by = new Map(accounts.map(a => [a.number, a]))
  return (n: string) => by.get(n) ?? by.get(synthetic(n))
}

/** Dekret ZAM: zerowanie kont wynikowych (pozycje RZiS, w tym 870) z przeniesieniem na 860. */
export function closingEntry(lines: LedgerLine[], accounts: GlAccountRow[], year: number): GlEntryInput | null {
  const find = finder(accounts)
  const out: GlLineInput[] = []
  let to860 = 0
  for (const [acc, s0] of saldos(lines)) {
    const s = round2(s0)
    if (Math.abs(s) < 0.005 || !find(acc)?.pl_position) continue
    out.push({
      account_number: acc,
      side: s > 0 ? 'Ma' : 'Wn',
      amount: Math.abs(s),
      description: 'Przeksięgowanie salda na wynik finansowy',
    })
    to860 = round2(to860 + s)
  }
  if (!out.length) return null
  if (Math.abs(to860) >= 0.005)
    out.push({
      account_number: '860',
      side: to860 > 0 ? 'Wn' : 'Ma',
      amount: Math.abs(to860),
      description: to860 > 0 ? 'Strata netto' : 'Zysk netto',
    })
  // jeśli wynik = 0, wpisy na kontach wynikowych bilansują się same
  const date = `${year}-12-31`
  return {
    journal: 'ZAM',
    doc_number: `ZAM/${year}/1`,
    doc_date: date,
    booking_date: date,
    description: `Przeksięgowanie kont wynikowych na wynik finansowy ${year}`,
    source_key: `zam:${year}`,
    lines: out,
  }
}

/** Dekret BO na 1 stycznia roku `year + 1` z sald na koniec roku `year`. */
export function openingEntry(lines: LedgerLine[], accounts: GlAccountRow[], year: number): GlEntryInput | null {
  const find = finder(accounts)
  const out: GlLineInput[] = []
  let result = 0 // saldo Wn−Ma do przeniesienia na 820
  for (const [acc, s0] of saldos(lines)) {
    const s = round2(s0)
    if (Math.abs(s) < 0.005) continue
    const a = find(acc)
    if (a?.settlement) continue // osobno, po dokumentach
    if (a?.pl_position || synthetic(acc) === '860') {
      result = round2(result + s)
      continue
    }
    out.push({ account_number: acc, side: s > 0 ? 'Wn' : 'Ma', amount: Math.abs(s) })
  }
  const settlementLines = lines.filter(l => find(l.account_number)?.settlement)
  for (const it of settlementItems(settlementLines, `${year}-12-31`)) {
    out.push({
      account_number: it.account,
      side: it.direction === 1 ? 'Wn' : 'Ma',
      amount: it.remaining,
      counterparty_nip: it.nip,
      counterparty_name: it.name,
      settlement_doc: it.doc || null,
      due_date: it.dueDate,
    })
  }
  if (Math.abs(result) >= 0.005)
    out.push({
      account_number: '820',
      side: result > 0 ? 'Wn' : 'Ma',
      amount: Math.abs(result),
      description: `Wynik finansowy ${year}`,
    })
  if (!out.length) return null
  // wyrównanie groszowych różnic zaokrągleń z rozbicia rozrachunków
  const diff = round2(out.reduce((s, l) => s + (l.side === 'Wn' ? l.amount : -l.amount), 0))
  if (Math.abs(diff) >= 0.005 && Math.abs(diff) <= 0.05)
    out.push({
      account_number: '820',
      side: diff > 0 ? 'Ma' : 'Wn',
      amount: Math.abs(diff),
      description: 'Różnice zaokrągleń',
    })
  const date = `${year + 1}-01-01`
  return {
    journal: 'BO',
    doc_number: `BO/${year + 1}`,
    doc_date: date,
    booking_date: date,
    description: `Bilans otwarcia ${year + 1} (z sald na 31.12.${year})`,
    source_key: `bo:${year + 1}`,
    lines: out,
  }
}
