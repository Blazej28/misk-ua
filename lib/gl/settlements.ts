/**
 * Rozrachunki z kontrahentami na podstawie zapisów kont rozrachunkowych (201, 202, 240…).
 * Pozycja = konto + kontrahent + dokument. Zapłaty bez wskazanego dokumentu rozliczamy FIFO
 * (najstarszy termin płatności najpierw). Bez importów serwerowych — działa też w przeglądarce.
 */

import { daysLate, lateInterest } from '@/lib/invoicing/late-interest'
import { round2 } from '@/lib/utils'

export interface SettlementLine {
  account_number: string
  side: 'Wn' | 'Ma'
  amount: number
  booking_date: string
  doc_number?: string | null
  counterparty_nip: string | null
  counterparty_name: string | null
  settlement_doc: string | null
  due_date: string | null
}

export interface Payment {
  date: string
  amount: number
}

export interface SettlementItem {
  account: string
  partyKey: string
  nip: string | null
  name: string
  doc: string
  docDate: string
  dueDate: string | null
  /** +1 należność (saldo Wn), −1 zobowiązanie (saldo Ma) */
  direction: 1 | -1
  original: number
  settled: number
  remaining: number
  payments: Payment[]
  daysOverdue: number
}

export interface PartySummary {
  partyKey: string
  nip: string | null
  name: string
  receivable: number
  payable: number
  overdueReceivable: number
  overduePayable: number
  items: number
}

export const partyKeyOf = (nip: string | null, name: string | null) =>
  nip ? `nip:${nip}` : `name:${(name ?? '').trim().toLowerCase()}`

/** Pozycje rozrachunkowe na dzień `onDate` (zapisy późniejsze pomijamy). Zwraca także rozliczone, gdy `all`. */
export function settlementItems(
  lines: SettlementLine[],
  onDate: string,
  opts: { all?: boolean } = {},
): SettlementItem[] {
  const groups = new Map<string, SettlementLine[]>()
  for (const l of lines) {
    if (l.booking_date > onDate || !l.amount) continue
    const k = `${l.account_number}|${partyKeyOf(l.counterparty_nip, l.counterparty_name)}`
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(l)
  }
  const out: SettlementItem[] = []
  for (const [k, ls] of groups) {
    const [account, partyKey] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)]
    const nip = ls.find(l => l.counterparty_nip)?.counterparty_nip ?? null
    const name = ls.find(l => l.counterparty_name)?.counterparty_name ?? nip ?? '(bez kontrahenta)'
    ls.sort((a, b) => a.booking_date.localeCompare(b.booking_date))
    // dokumenty: pierwsza strona dokumentu to obciążenie, przeciwna — zapłata/korekta
    const docs = new Map<string, SettlementItem & { chargeSide: 'Wn' | 'Ma' }>()
    const loose: SettlementLine[] = []
    for (const raw of ls) {
      const doc = (raw.settlement_doc ?? '').trim()
      // storno czerwone (kwota ujemna): przy znanym dokumencie cofa jego obciążenie albo zapłatę po tej samej
      // stronie, bez dokumentu usuwa taki sam wcześniejszy zapis, a w pozostałych przypadkach działa jak zapis
      // po stronie przeciwnej
      if (raw.amount < 0 && !doc) {
        const i = loose.findIndex(x => x.side === raw.side && round2(x.amount + raw.amount) === 0)
        if (i >= 0) {
          loose.splice(i, 1)
          continue
        }
      }
      const l: SettlementLine =
        raw.amount < 0 && !docs.has(doc) ? { ...raw, amount: -raw.amount, side: raw.side === 'Wn' ? 'Ma' : 'Wn' } : raw
      if (!doc) {
        loose.push(l)
        continue
      }
      let it = docs.get(doc)
      if (!it) {
        it = {
          account,
          partyKey,
          nip,
          name,
          doc,
          docDate: l.booking_date,
          dueDate: l.due_date,
          direction: l.side === 'Wn' ? 1 : -1,
          original: 0,
          settled: 0,
          remaining: 0,
          payments: [],
          daysOverdue: 0,
          chargeSide: l.side,
        }
        docs.set(doc, it)
      }
      if (l.side === it.chargeSide) {
        it.original += l.amount
        if (!it.dueDate && l.due_date) it.dueDate = l.due_date
      } else {
        it.settled += l.amount
        const undone = l.amount < 0 ? it.payments.findIndex(p => round2(p.amount + l.amount) === 0) : -1
        if (undone >= 0) it.payments.splice(undone, 1)
        else it.payments.push({ date: l.booking_date, amount: l.amount })
      }
    }
    // zapłaty bez dokumentu: FIFO na otwarte dokumenty z przeciwną stroną obciążenia
    const open = () =>
      [...docs.values()]
        .filter(d => d.original - d.settled > 0.004)
        .sort((a, b) => (a.dueDate ?? a.docDate).localeCompare(b.dueDate ?? b.docDate))
    for (const l of loose) {
      let rest = l.amount
      for (const d of open()) {
        if (rest <= 0.004) break
        if (d.chargeSide === l.side) continue
        const a = Math.min(rest, d.original - d.settled)
        d.settled += a
        d.payments.push({ date: l.booking_date, amount: round2(a) })
        rest -= a
      }
      if (rest > 0.004) {
        // nadpłata / zaliczka / dokument bez rozliczenia — osobna pozycja
        const key = `__${l.side}`
        let it = docs.get(key)
        if (!it) {
          it = {
            account,
            partyKey,
            nip,
            name,
            doc: '',
            docDate: l.booking_date,
            dueDate: null,
            direction: l.side === 'Wn' ? 1 : -1,
            original: 0,
            settled: 0,
            remaining: 0,
            payments: [],
            daysOverdue: 0,
            chargeSide: l.side,
          }
          docs.set(key, it)
        }
        it.original += rest
      }
    }
    // nadpłaty kompensują się z otwartymi pozycjami przeciwnej strony tylko w saldzie kontrahenta, pozycje zostają osobno
    for (const d of docs.values()) {
      const remaining = round2(d.original - d.settled)
      const { chargeSide: _c, ...item } = d
      item.original = round2(item.original)
      item.settled = round2(item.settled)
      item.remaining = remaining
      // dokument rozliczony z nadwyżką zapłaty (np. korekta) — zmienia kierunek
      if (remaining < 0) {
        item.direction = (item.direction * -1) as 1 | -1
        item.remaining = -remaining
      }
      item.daysOverdue = item.remaining > 0.004 && item.dueDate ? daysLate(item.dueDate, onDate) : 0
      if (opts.all || item.remaining > 0.004) out.push(item)
    }
  }
  return out.sort(
    (a, b) => a.name.localeCompare(b.name, 'pl') || (a.dueDate ?? a.docDate).localeCompare(b.dueDate ?? b.docDate),
  )
}

export const AGING_BUCKETS: { key: string; label: string; from: number; to: number }[] = [
  { key: 'current', label: 'W terminie', from: -Infinity, to: 0 },
  { key: 'd30', label: '1–30 dni', from: 1, to: 30 },
  { key: 'd60', label: '31–60 dni', from: 31, to: 60 },
  { key: 'd90', label: '61–90 dni', from: 61, to: 90 },
  { key: 'd180', label: '91–180 dni', from: 91, to: 180 },
  { key: 'd365', label: '181–365 dni', from: 181, to: 365 },
  { key: 'over', label: 'Powyżej roku', from: 366, to: Infinity },
]

/** Wiekowanie: suma pozostałych kwot w przedziałach przeterminowania, osobno należności i zobowiązania. */
export function aging(items: SettlementItem[]) {
  const res = AGING_BUCKETS.map(b => ({ ...b, receivable: 0, payable: 0 }))
  for (const it of items) {
    const b = res.find(x => it.daysOverdue >= x.from && it.daysOverdue <= x.to) ?? res[0]
    if (it.direction === 1) b.receivable = round2(b.receivable + it.remaining)
    else b.payable = round2(b.payable + it.remaining)
  }
  return res
}

/** Salda per kontrahent (należności i zobowiązania osobno, bez kompensaty). */
export function partySummaries(items: SettlementItem[]): PartySummary[] {
  const m = new Map<string, PartySummary>()
  for (const it of items) {
    let p = m.get(it.partyKey)
    if (!p) {
      p = {
        partyKey: it.partyKey,
        nip: it.nip,
        name: it.name,
        receivable: 0,
        payable: 0,
        overdueReceivable: 0,
        overduePayable: 0,
        items: 0,
      }
      m.set(it.partyKey, p)
    }
    p.items++
    if (it.direction === 1) {
      p.receivable = round2(p.receivable + it.remaining)
      if (it.daysOverdue > 0) p.overdueReceivable = round2(p.overdueReceivable + it.remaining)
    } else {
      p.payable = round2(p.payable + it.remaining)
      if (it.daysOverdue > 0) p.overduePayable = round2(p.overduePayable + it.remaining)
    }
  }
  return [...m.values()].sort((a, b) => b.receivable + b.payable - (a.receivable + a.payable))
}

export interface InterestRow {
  doc: string
  dueDate: string
  amount: number
  paidDate: string | null
  days: number
  interest: number
}

/**
 * Odsetki za opóźnienie dla należności kontrahenta: od każdej zapłaty po terminie (do dnia zapłaty)
 * oraz od kwoty nadal niezapłaconej (do `onDate`). Stopa roczna w %.
 */
export function interestRows(items: SettlementItem[], ratePct: number, onDate: string): InterestRow[] {
  const rows: InterestRow[] = []
  for (const it of items) {
    if (it.direction !== 1 || !it.dueDate || !it.doc) continue
    for (const p of it.payments) {
      const days = daysLate(it.dueDate, p.date)
      if (days > 0)
        rows.push({
          doc: it.doc,
          dueDate: it.dueDate,
          amount: p.amount,
          paidDate: p.date,
          days,
          interest: lateInterest(p.amount, ratePct, days),
        })
    }
    if (it.remaining > 0.004) {
      const days = daysLate(it.dueDate, onDate)
      if (days > 0)
        rows.push({
          doc: it.doc,
          dueDate: it.dueDate,
          amount: it.remaining,
          paidDate: null,
          days,
          interest: lateInterest(it.remaining, ratePct, days),
        })
    }
  }
  return rows
}
