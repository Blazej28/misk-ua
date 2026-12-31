/**
 * Kontrola ciągłości numeracji faktur sprzedaży (logika bez bazy, testowana w tests/numbering-check.test.ts).
 *
 * Wejście: faktury sprzedaży ze wszystkich źródeł (wystawione w aplikacji, pobrane z KSeF / e-faktur,
 * przeniesione z innego programu, wgrane pliki). Wyjście:
 * - luki: brakujące numery w serii (np. OBE/25/08/2026 między 24 a 26),
 * - duplikaty: ten sam numer na więcej niż jednej fakturze,
 * - możliwe duplikaty: różne numery, ale ten sam nabywca, kwota i data wystawienia.
 * Wzór serii (FV/{NR}/{MM}/{RRRR}…) i sposób zerowania wykrywa ksef-numbering.ts.
 */
import { detectAllSeries, parseInvoiceNumber, seriesKeyOf } from './ksef-numbering'
import { formatInvoiceNumber, numberPeriod, type NumberReset } from './numbering'
import { round2 } from '@/lib/utils'

export type CheckSource = 'app' | 'ksef' | 'import' | 'file'

export interface CheckRow {
  source: CheckSource
  id: string
  number: string
  issue_date: string
  gross: number | null
  currency?: string | null
  buyer_nip?: string | null
  buyer_name?: string | null
  /** Numer KSeF / e-faktury: ten sam numer w dwóch źródłach = ta sama faktura, nie duplikat. */
  ksef_number?: string | null
}

export interface CheckEntry {
  source: CheckSource
  id: string
  number: string
  issue_date: string
  gross: number | null
  currency: string | null
  buyer: string | null
}

export interface GapItem {
  key: string
  series: string
  period: string
  /** Pierwszy i ostatni brakujący numer (dla jednego numeru: ten sam). */
  from: string
  to: string
  count: number
  /** Brakujące numery (najwyżej MAX_LISTED). */
  numbers: string[]
  /** Numery sąsiednie: po jakiej i przed jaką fakturą jest luka (null: luka na początku okresu). */
  after: string | null
  before: string | null
}

export interface DuplicateItem {
  key: string
  number: string
  /** same: ta sama faktura zapisana dwa razy (ta sama data i kwota); different: ten sam numer na różnych fakturach. */
  kind: 'same' | 'different'
  entries: CheckEntry[]
}

export interface PossibleDuplicateItem {
  key: string
  buyer: string
  gross: number
  issue_date: string
  entries: CheckEntry[]
}

export interface SeriesInfo {
  pattern: string
  reset: NumberReset
  count: number
  last_number: string
}

export interface CheckResult {
  window_from: string
  invoices: number
  sources: Record<CheckSource, number>
  series: SeriesInfo[]
  gaps: GapItem[]
  duplicates: DuplicateItem[]
  possible: PossibleDuplicateItem[]
  /** Pozycje oznaczone wcześniej jako wyjaśnione (nie liczą się do wyniku). */
  dismissed: number
}

/** Luka dłuższa niż to nie jest pokazywana numer po numerze, tylko jako zakres. */
const MAX_LISTED = 30
/** Seria musi mieć co najmniej tyle faktur, żeby szukać w niej luk (pojedyncze numery to szum). */
const MIN_SERIES = 3
/** Zakres brakujących numerów większy niż ten to raczej inna seria albo literówka, nie luka. */
const MAX_GAP = 500

const SOURCE_ORDER: CheckSource[] = ['app', 'ksef', 'import', 'file']

export const numberKey = (n: string) => n.replace(/\s+/g, '').toUpperCase()
const normName = (s: string) =>
  s
    .toLowerCase()
    .replace(/["'„”«»]/g, '')
    .replace(/\b(sp\.?\s*z\s*o\.?\s*o\.?|s\.?\s*r\.?\s*o\.?|spółka|tov|тов|фоп)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
const normNip = (s: string) => s.replace(/[^0-9A-Za-zА-Яа-яІіЇїЄєҐґ]/g, '').toUpperCase()

function buyerOf(r: CheckRow): string | null {
  if (r.buyer_nip && normNip(r.buyer_nip)) return `nip:${normNip(r.buyer_nip)}`
  if (r.buyer_name && normName(r.buyer_name)) return `name:${normName(r.buyer_name)}`
  return null
}

function entryOf(r: CheckRow): CheckEntry {
  return {
    source: r.source,
    id: r.id,
    number: r.number.trim(),
    issue_date: r.issue_date.slice(0, 10),
    gross: r.gross == null ? null : round2(Number(r.gross)),
    currency: r.currency ?? null,
    buyer: r.buyer_name?.trim() || r.buyer_nip?.trim() || null,
  }
}

/**
 * Numer może mieć dwa odczyty, gdy numer kolejny równa się miesiącowi (OBE/10/10/2025:
 * {NR}/{MM} albo {MM}/{NR}) albo rokowi (FV/2026/2026). Zwraca wszystkie odczyty; wybór według serii, w której są pozostałe faktury.
 */
function readings(num: string, date: string): Array<{ pattern: string; seq: number }> {
  const first = parseInvoiceNumber(num, date)
  if (!first) return []
  const out = [first]
  const m = date.slice(5, 7)
  const parts = num.trim().split(/([\/\-_.\s]+)/)
  const tokens = first.pattern.split(/([\/\-_.\s]+)/)
  if (parts.length === tokens.length) {
    const ni = tokens.findIndex(t => /^\{NR\d?\}$/.test(t))
    // Numer kolejny równy miesiącowi (OBE/10/10/2025) albo rokowi (FV/2026/2026): oba odczyty są możliwe
    for (const [token, value] of [
      ['{MM}', m],
      ['{RRRR}', date.slice(0, 4)],
    ]) {
      const ti = tokens.indexOf(token)
      if (ti < 0 || ni < 0 || parts[ti] !== value) continue
      if (!/^\d+$/.test(parts[ni]) || Number(parts[ni]) !== Number(value)) continue
      const alt = [...tokens]
      alt[ti] = parts[ti].length > 1 && parts[ti].startsWith('0') ? `{NR${parts[ti].length}}` : '{NR}'
      alt[ni] = token
      out.push({ pattern: alt.join(''), seq: Number(parts[ti]) })
    }
  }
  return out
}

interface Parsed {
  row: CheckRow
  series: string
  pattern: string
  seq: number
}

/**
 * Zerowanie numeracji. Przy {MM} i roku we wzorze porównujemy kolejne miesiące TEGO SAMEGO roku:
 * numer zaczyna się od nowa → co miesiąc, rośnie dalej → co rok (przejście roku nie przesądza).
 */
function resetOf(pattern: string, list: Parsed[]): NumberReset {
  const hasYear = /\{RR(RR)?\}/.test(pattern)
  if (!hasYear) return 'never'
  if (!/\{MM\}/.test(pattern)) return 'yearly'
  const byMonth = new Map<string, number[]>()
  for (const p of list) {
    const k = p.row.issue_date.slice(0, 7)
    byMonth.set(k, [...(byMonth.get(k) ?? []), p.seq])
  }
  const months = [...byMonth.keys()].sort()
  let restarts = 0
  let continues = 0
  for (let i = 1; i < months.length; i++) {
    if (months[i].slice(0, 4) !== months[i - 1].slice(0, 4)) continue
    const min = Math.min(...byMonth.get(months[i])!)
    const prevMax = Math.max(...byMonth.get(months[i - 1])!)
    if (min <= prevMax) restarts++
    else continues++
  }
  if (restarts || continues) return restarts > continues ? 'monthly' : 'yearly'
  return months.every(m => Math.min(...byMonth.get(m)!) <= 3) ? 'monthly' : 'yearly'
}

export function analyzeNumbering(
  rows: CheckRow[],
  opts: { windowFrom: string; dismissed?: Iterable<string> },
): CheckResult {
  const dismissed = new Set(opts.dismissed ?? [])
  const valid = rows.filter(r => r.number?.trim() && r.issue_date)
  const sources: Record<CheckSource, number> = { app: 0, ksef: 0, import: 0, file: 0 }

  // 1. Ta sama faktura w dwóch źródłach (ten sam numer KSeF) liczy się raz
  const sorted = [...valid].sort((a, b) => SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source))
  const byKsef = new Set<string>()
  const unique: CheckRow[] = []
  for (const r of sorted) {
    const k = r.ksef_number?.trim()
    if (k) {
      const key = `${k}|${numberKey(r.number)}`
      if (byKsef.has(key)) continue
      byKsef.add(key)
    }
    unique.push(r)
  }
  for (const r of unique) sources[r.source]++

  // 2. Duplikaty numerów
  const byNumber = new Map<string, CheckRow[]>()
  for (const r of unique) byNumber.set(numberKey(r.number), [...(byNumber.get(numberKey(r.number)) ?? []), r])
  const duplicates: DuplicateItem[] = []
  for (const [k, list] of byNumber) {
    if (list.length < 2) continue
    const same = list.every(
      r =>
        r.issue_date.slice(0, 10) === list[0].issue_date.slice(0, 10) &&
        round2(Number(r.gross ?? 0)) === round2(Number(list[0].gross ?? 0)),
    )
    duplicates.push({
      key: `dup|${k}`,
      number: list[0].number.trim(),
      kind: same ? 'same' : 'different',
      entries: list.map(entryOf),
    })
  }

  // 3. Możliwe duplikaty: inny numer, ale ten sam nabywca, kwota i dzień
  const byDeal = new Map<string, CheckRow[]>()
  for (const list of byNumber.values()) {
    const r = list[0]
    const buyer = buyerOf(r)
    const gross = Number(r.gross ?? 0)
    if (!buyer || !(gross > 0)) continue
    const k = `${buyer}|${round2(gross)}|${r.issue_date.slice(0, 10)}`
    byDeal.set(k, [...(byDeal.get(k) ?? []), r])
  }
  const possible: PossibleDuplicateItem[] = []
  for (const list of byDeal.values()) {
    if (list.length < 2) continue
    const nums = list.map(r => numberKey(r.number)).sort()
    possible.push({
      key: `possible|${nums.join('|')}`,
      buyer: list[0].buyer_name?.trim() || list[0].buyer_nip?.trim() || '',
      gross: round2(Number(list[0].gross)),
      issue_date: list[0].issue_date.slice(0, 10),
      entries: list.map(entryOf),
    })
  }

  // 4. Luki w seriach
  const distinct = [...byNumber.values()].map(l => l[0])
  const votes = new Map<string, number>()
  const reads = distinct.map(r => ({ r, opts: readings(r.number, r.issue_date) }))
  for (const { opts: o } of reads)
    if (o.length === 1) votes.set(seriesKeyOf(o[0].pattern), (votes.get(seriesKeyOf(o[0].pattern)) ?? 0) + 1)
  const parsed: Parsed[] = []
  for (const { r, opts: o } of reads) {
    if (!o.length) continue
    const best = [...o].sort(
      (a, b) => (votes.get(seriesKeyOf(b.pattern)) ?? 0) - (votes.get(seriesKeyOf(a.pattern)) ?? 0),
    )[0]
    parsed.push({ row: r, series: seriesKeyOf(best.pattern), pattern: best.pattern, seq: best.seq })
  }
  const bySeries = new Map<string, Parsed[]>()
  for (const p of parsed) bySeries.set(p.series, [...(bySeries.get(p.series) ?? []), p])

  const series: SeriesInfo[] = []
  const gaps: GapItem[] = []
  for (const [, list] of bySeries) {
    if (list.length < MIN_SERIES) continue
    // Sposób zerowania (co miesiąc / co rok / ciągła) z całej serii
    const det = detectAllSeries(list.map(p => ({ invoice_number: p.row.number, issue_date: p.row.issue_date })))[0]
    const pattern = det?.pattern ?? list[0].pattern
    const reset = resetOf(pattern, list)
    const last = [...list].sort((a, b) => b.row.issue_date.localeCompare(a.row.issue_date) || b.seq - a.seq)[0]
    series.push({ pattern, reset, count: list.length, last_number: last.row.number.trim() })
    const byPeriod = new Map<string, Parsed[]>()
    for (const p of list) {
      const per = numberPeriod(p.row.issue_date, reset)
      byPeriod.set(per, [...(byPeriod.get(per) ?? []), p])
    }
    const periods = [...byPeriod.keys()].sort()
    periods.forEach((per, pi) => {
      const items = byPeriod.get(per)!.sort((a, b) => a.seq - b.seq)
      // Okres sprzed okna albo pierwszy znany okres: początek mógł być w innym programie – szukamy luk tylko między numerami
      const startKnown = pi > 0 && reset !== 'never'
      const inWindow = items.some(i => i.row.issue_date.slice(0, 10) >= opts.windowFrom)
      if (!inWindow) return
      const pushGap = (from: number, to: number, prev: Parsed | null, next: Parsed) => {
        const count = to - from + 1
        if (count <= 0 || count > MAX_GAP) return
        // Brakujący numer dostaje miesiąc/rok z poprzedniej faktury (albo następnej, gdy luka na początku)
        const near = prev ?? next
        const ref = near.row.issue_date.slice(0, 10)
        // Zapis jak u sąsiedniej faktury (z zerem wiodącym albo bez: OBE/04/… obok OBE/03/…)
        const zeroPad = /\{NR\d\}/.test(near.pattern)
          ? near.pattern
          : near.pattern.replace(
              /\{NR\d?\}/,
              /\{NR\d\}/.test(pattern) && near.seq >= 10 ? pattern.match(/\{NR\d?\}/)![0] : '{NR}',
            )
        const fmt = (seq: number) => formatInvoiceNumber(zeroPad, seq, ref)
        const numbers: string[] = []
        for (let s = from; s <= to && numbers.length < MAX_LISTED; s++) numbers.push(fmt(s))
        const fromN = fmt(from)
        const toN = fmt(to)
        gaps.push({
          key: `gap|${numberKey(fromN)}|${numberKey(toN)}`,
          series: pattern,
          period: per,
          from: fromN,
          to: toN,
          count,
          numbers,
          after: prev ? prev.row.number.trim() : null,
          before: next.row.number.trim(),
        })
      }
      if (startKnown && items[0].seq > 1) pushGap(1, items[0].seq - 1, null, items[0])
      for (let i = 1; i < items.length; i++) {
        if (items[i].seq - items[i - 1].seq > 1) pushGap(items[i - 1].seq + 1, items[i].seq - 1, items[i - 1], items[i])
      }
    })
  }

  // Tylko faktury z okna kontroli (duplikaty/możliwe duplikaty, w których jest choć jedna faktura z okna)
  const recent = (e: CheckEntry[]) => e.some(x => x.issue_date >= opts.windowFrom)
  const isDismissed = (k: string) => dismissed.has(k)
  const dupOut = duplicates.filter(d => recent(d.entries) && !isDismissed(d.key))
  const posOut = possible.filter(d => recent(d.entries) && !isDismissed(d.key))
  // Luka wyjaśniona częściowo (np. jeden numer anulowany) – klucz luki zmienia się, gdy dojdą faktury, więc wyjaśnienie dotyczy też pojedynczych numerów
  const gapOut = gaps.filter(
    g => !isDismissed(g.key) && !(g.count === 1 && isDismissed(`gap|${numberKey(g.from)}|${numberKey(g.from)}`)),
  )
  const total =
    duplicates.filter(d => recent(d.entries)).length + possible.filter(d => recent(d.entries)).length + gaps.length

  return {
    window_from: opts.windowFrom,
    invoices: unique.length,
    sources,
    series: series.sort((a, b) => b.count - a.count),
    gaps: gapOut.sort(
      (a, b) =>
        a.series.localeCompare(b.series) ||
        a.period.localeCompare(b.period) ||
        a.from.localeCompare(b.from, undefined, { numeric: true }),
    ),
    duplicates: dupOut.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })),
    possible: posOut,
    dismissed: total - gapOut.length - dupOut.length - posOut.length,
  }
}

/** Klucze wszystkich znalezionych pozycji (do porównania z poprzednią kontrolą: powiadamiamy tylko o nowych). */
export function findingKeys(r: Pick<CheckResult, 'gaps' | 'duplicates' | 'possible'>): string[] {
  return [...r.gaps.map(g => g.key), ...r.duplicates.map(d => d.key), ...r.possible.map(p => p.key)]
}

/** Liczba brakujących numerów (suma luk). */
export const missingCount = (r: Pick<CheckResult, 'gaps'>) => r.gaps.reduce((s, g) => s + g.count, 0)
