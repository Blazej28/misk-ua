/**
 * Wykrywanie nietypowych rzeczy w danych firmy (etap 5 MiSKi): możliwe duble faktur zakupu, nietypowo wysoka kwota
 * od stałego dostawcy, nowy numer konta odbiorcy przelewu. Czyste funkcje (testy w tests/miska-anomalies.test.ts).
 * Teksty po polsku – trafiają tylko do modelu, który odpowiada w języku wersji. Plik identyczny w PL, SK i UA.
 */

export interface AnomalyPurchase {
  id: string
  seller_nip: string | null
  seller_name: string | null
  invoice_number: string | null
  issue_date: string | null
  created_at?: string | null
  gross_amount: number | string | null
  currency: string | null
}

export interface AnomalyTx {
  id: string
  booking_date: string
  amount: number | string
  counterparty_name: string | null
  counterparty_account: string | null
  currency?: string | null
}

export type AnomalyKind = 'duplicate' | 'unusual-amount' | 'new-account'

export interface Anomaly {
  key: string
  kind: AnomalyKind
  date: string
  text: string
  link: string | null
}

const LEGAL =
  /\b(sp(ółka|olka)?|z\s*o\.?\s*o|s\.?\s*a|s\.?\s*c|sp\.?\s*j|sp\.?\s*k|s\.?\s*r\.?\s*o|a\.?\s*s|tov|тов|фоп|пп|ltd|gmbh|inc)\b\.?/giu

export function normName(s: string | null | undefined): string {
  return (s ?? '')
    .toLowerCase()
    .replace(LEGAL, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .slice(0, 60)
}

export const digits = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '')
const normNo = (s: string | null | undefined) =>
  (s ?? '')
    .toUpperCase()
    .replace(/[\s_]+/g, '')
    .replace(/^(FV|FA|F)[-/]?/, '')
const num = (v: number | string | null | undefined) => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : 0
}
const money = (n: number, cur: string | null | undefined) => `${Math.abs(n).toFixed(2)} ${cur || ''}`.trim()
const sellerKey = (r: AnomalyPurchase) => {
  const nip = digits(r.seller_nip)
  return nip.length >= 6 ? `n${nip}` : normName(r.seller_name) ? `s${normName(r.seller_name)}` : ''
}
const dateOf = (r: AnomalyPurchase) => (r.issue_date || r.created_at || '').slice(0, 10)

export function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Ta sama faktura dwa razy: ten sam dostawca i numer albo ten sam dostawca, kwota i dzień (różne numery). */
export function findDuplicates(rows: AnomalyPurchase[], since: string): Anomaly[] {
  const out: Anomaly[] = []
  const seen = new Set<string>()
  const groups = new Map<string, AnomalyPurchase[]>()
  for (const r of rows) {
    const sk = sellerKey(r)
    if (!sk || num(r.gross_amount) === 0) continue
    const no = normNo(r.invoice_number)
    if (no) groups.set(`no|${sk}|${no}`, [...(groups.get(`no|${sk}|${no}`) ?? []), r])
    const d = dateOf(r)
    if (d)
      groups.set(`amt|${sk}|${d}|${num(r.gross_amount).toFixed(2)}|${r.currency ?? ''}`, [
        ...(groups.get(`amt|${sk}|${d}|${num(r.gross_amount).toFixed(2)}|${r.currency ?? ''}`) ?? []),
        r,
      ])
  }
  for (const [g, list] of groups) {
    const ids = [...new Set(list.map(r => r.id))].sort()
    if (ids.length < 2) continue
    if (!list.some(r => dateOf(r) >= since)) continue
    const key = `dup:${ids.join(',')}`.slice(0, 200)
    if (seen.has(key)) continue
    seen.add(key)
    const r = list[0]
    const same = g.startsWith('no|')
      ? `ten sam numer ${r.invoice_number}`
      : `ta sama kwota i dzień, numery: ${[...new Set(list.map(x => x.invoice_number || '?'))].join(', ')}`
    out.push({
      key,
      kind: 'duplicate',
      date: list.map(dateOf).sort().at(-1) ?? '',
      text: `Możliwy dubel faktury zakupu: ${r.seller_name ?? r.seller_nip ?? '?'} – ${ids.length}× ${money(num(r.gross_amount), r.currency)} (${same})`,
      link: `/ksef/${list.find(x => dateOf(x) >= since)?.id ?? r.id}`,
    })
  }
  return out
}

/** Kwota ponad 3× wyższa niż zwykle u tego dostawcy (co najmniej 4 wcześniejsze faktury, różnica ≥ 500). */
export function findUnusualAmounts(rows: AnomalyPurchase[], since: string): Anomaly[] {
  const bySeller = new Map<string, AnomalyPurchase[]>()
  for (const r of rows) {
    const sk = sellerKey(r)
    if (!sk || num(r.gross_amount) <= 0) continue
    const k = `${sk}|${r.currency ?? ''}`
    bySeller.set(k, [...(bySeller.get(k) ?? []), r])
  }
  const out: Anomaly[] = []
  for (const list of bySeller.values()) {
    list.sort((a, b) => dateOf(a).localeCompare(dateOf(b)))
    list.forEach((r, i) => {
      if (dateOf(r) < since) return
      const prior = list
        .slice(0, i)
        .filter(p => dateOf(p) < dateOf(r))
        .map(p => num(p.gross_amount))
      if (prior.length < 4) return
      const m = median(prior)
      const v = num(r.gross_amount)
      if (m > 0 && v > 3 * m && v - m >= 500) {
        out.push({
          key: `amt:${r.id}`,
          kind: 'unusual-amount',
          date: dateOf(r),
          text: `Nietypowo wysoka kwota: ${r.seller_name ?? r.seller_nip ?? '?'} ${r.invoice_number ?? ''} – ${money(v, r.currency)}, zwykle ok. ${money(m, r.currency)}`,
          link: `/ksef/${r.id}`,
        })
      }
    })
  }
  return out
}

/** Przelew wychodzący na inny numer konta niż wcześniejsze przelewy do tego samego odbiorcy (możliwe oszustwo „zmiana konta”). */
export function findNewAccounts(txs: AnomalyTx[], since: string): Anomaly[] {
  const byName = new Map<string, AnomalyTx[]>()
  for (const t of txs) {
    const acc = digits(t.counterparty_account)
    const n = normName(t.counterparty_name)
    if (num(t.amount) >= 0 || acc.length < 10 || n.length < 3) continue
    byName.set(n, [...(byName.get(n) ?? []), t])
  }
  const out: Anomaly[] = []
  const seen = new Set<string>()
  for (const [n, list] of byName) {
    list.sort((a, b) => a.booking_date.localeCompare(b.booking_date))
    list.forEach(t => {
      if (t.booking_date < since) return
      const acc = digits(t.counterparty_account)
      const before = new Set(list.filter(p => p.booking_date < t.booking_date).map(p => digits(p.counterparty_account)))
      if (!before.size || before.has(acc)) return
      const key = `acct:${n.slice(0, 40)}:${acc.slice(-8)}`
      if (seen.has(key)) return
      seen.add(key)
      const prev = [...before].map(a => `…${a.slice(-4)}`).join(', ')
      out.push({
        key,
        kind: 'new-account',
        date: t.booking_date,
        text: `Nowy numer konta odbiorcy: ${t.counterparty_name} – przelew ${money(num(t.amount), t.currency)} z ${t.booking_date} na konto …${acc.slice(-4)}, wcześniej ${prev}. Sprawdź, czy dostawca naprawdę zmienił konto.`,
        link: null,
      })
    })
  }
  return out
}

/** Wszystkie wykryte rzeczy bez odrzuconych („w porządku”), najnowsze najpierw. */
export function collectAnomalies(o: {
  purchases: AnomalyPurchase[]
  txs: AnomalyTx[]
  since: string
  dismissed: ReadonlySet<string>
}): Anomaly[] {
  return [
    ...findDuplicates(o.purchases, o.since),
    ...findUnusualAmounts(o.purchases, o.since),
    ...findNewAccounts(o.txs, o.since),
  ]
    .filter(a => !o.dismissed.has(a.key))
    .sort((a, b) => b.date.localeCompare(a.date))
}
