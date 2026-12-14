/**
 * Rozliczenie wypłat: należne z list płac i rachunków ↔ przelewy (i KW z kasy) do każdej osoby.
 *
 * Wypłaty często idą w innym miesiącu niż lista (zaliczka wcześniej, reszta później, dwie listy jednym
 * przelewem), więc dopasowanie jest kilkuetapowe – po kolei:
 *   1. ta sama kwota co „do wypłaty” z listy, w oknie ±120 dni (najbliższa data),
 *   2. miesiąc z tytułu przelewu („za 07/2026”, „wynagrodzenie sierpień 2026”) – gdy listy za ten miesiąc
 *      nie ma, przelew zostaje nieprzypisany z powodem „brak listy płac za MM/RRRR”,
 *   3. reszta po kolei na najstarsze niedopłacone listy (FIFO, kwota może się rozdzielić),
 *      a to, co zostanie, jest nadpłatą bez listy.
 * Suma dla osoby (wypłacono − do wypłaty) jest zawsze dokładna – dopasowanie wpływa tylko na to,
 * przy której liście widać różnicę.
 *
 * Tu wyłącznie czyste funkcje (bez bazy): odczyt wydruku konta 231 z programu księgowego i dopasowanie.
 * Serwer: ./server.ts, teksty: ./texts.ts.
 */

import type { Cell } from '@/lib/import/tabular'

export interface ReconDue {
  id: string
  /** Miesiąc, którego dotyczy lista (RRRR-MM), gdy da się ustalić. */
  period: string | null
  /** Data listy / rachunku (RRRR-MM-DD). */
  date: string
  /** Numer dokumentu albo nazwa listy. */
  label: string
  /** Rodzaj umowy (z konta przeciwstawnego albo z Kadr), opcjonalnie. */
  kind?: string | null
  /** Należne z listy (wynagrodzenie, które trzeba wypłacić przed potrąceniami z tej listy). */
  due: number
  /** Potrącenia z tej samej listy (np. zaliczki, komornik, potrącenia na liście). */
  deductions: number
}

export interface ReconPayment {
  id: string
  date: string
  /** Kwota wypłacona osobie (> 0); wpłata od osoby (zwrot) ma znak ujemny. */
  amount: number
  title: string
  /** Źródło: wyciąg, kasa, wydruk konta. */
  source: string
}

export interface ReconPersonInput {
  key: string
  name: string
  dues: ReconDue[]
  payments: ReconPayment[]
}

export type UnassignedReason = 'no_list' | 'surplus' | 'refund'

export interface ReconListResult extends ReconDue {
  /** Do wypłaty = należne − potrącenia. */
  net: number
  paid: number
  /** Wypłacono − do wypłaty: plus = nadpłata, minus = niedopłata. */
  diff: number
  payments: { id: string; date: string; amount: number; title: string; source: string; how: MatchHow }[]
}

export type MatchHow = 'exact' | 'title' | 'fifo'

export interface ReconUnassigned {
  id: string
  date: string
  amount: number
  title: string
  source: string
  reason: UnassignedReason
  /** Przy 'no_list': miesiąc z tytułu przelewu. */
  period?: string
}

export interface ReconPersonResult {
  key: string
  name: string
  due: number
  deductions: number
  net: number
  paid: number
  /** Wypłacono − do wypłaty (cała osoba): plus = nadpłata do zwrotu, minus = niedopłata. */
  diff: number
  lists: ReconListResult[]
  unassigned: ReconUnassigned[]
}

export interface ReconTotals {
  people: number
  overpaidPeople: number
  overpaid: number
  underpaidPeople: number
  underpaid: number
  lists: number
  unassigned: number
}

const EPS = 0.005
export const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100

const dayMs = 86_400_000
const daysBetween = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / dayMs

export const EXACT_WINDOW_DAYS = 120

const MONTH_WORDS: [RegExp, number][] = [
  [/stycz|january|\bjan\b|січ|leden|január/, 1],
  [/\blut|february|\bfeb\b|лют|únor|február/, 2],
  [/marz|march|\bmar\b|берез|březen|marec/, 3],
  [/kwie|april|\bapr\b|квіт|duben|apríl/, 4],
  [/\bmaj|\bmay\b|трав|květen|máj/, 5],
  [/czerw|june|\bjun\b|черв|červen|jún/, 6],
  [/\blip|july|\bjul\b|лип|červenec|júl/, 7],
  [/sierp|august|\baug\b|серп|srpen|august/, 8],
  [/wrze|september|\bsep\b|верес|září|september/, 9],
  [/pa[zź]dz|october|\boct\b|жовт|říjen|október/, 10],
  [/listop|november|\bnov\b|листоп|listopad/, 11],
  [/grud|december|\bdec\b|груд|prosinec|december/, 12],
]

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`

/**
 * Miesiąc z tytułu przelewu: „za 07/2026”, „07.2026”, „2026-07”, „wynagrodzenie sierpień 2026”, „za lipiec”.
 * Bez roku: najbliższy taki miesiąc nie później niż data przelewu.
 */
export function periodFromText(text: string | null | undefined, refDate: string): string | null {
  const t = (text ?? '').toLowerCase()
  if (!t) return null
  let m = t.match(/(?:^|[^\d])(\d{1,2})\s*[./-]\s*(20\d\d)(?!\d)/)
  if (m && +m[1] >= 1 && +m[1] <= 12) return ym(+m[2], +m[1])
  m = t.match(/(?:^|[^\d])(20\d\d)\s*[./-]\s*(\d{1,2})(?![\d.])/)
  if (m && +m[2] >= 1 && +m[2] <= 12) return ym(+m[1], +m[2])
  for (const [re, n] of MONTH_WORDS) {
    if (!re.test(t)) continue
    const y = t.match(/20\d\d/)
    if (y) return ym(+y[0], n)
    const ry = +refDate.slice(0, 4)
    const rm = +refDate.slice(5, 7)
    if (!ry || !rm) return null
    return ym(n <= rm ? ry : ry - 1, n)
  }
  return null
}

/** Dopasowanie wypłat jednej osoby do jej list (opis algorytmu na górze pliku). */
export function reconcilePerson(p: ReconPersonInput): ReconPersonResult {
  const lists: ReconListResult[] = [...p.dues]
    .sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label))
    .map(d => ({ ...d, net: round2(d.due - d.deductions), paid: 0, diff: 0, payments: [] }))
  const unassigned: ReconUnassigned[] = []
  const pays = [...p.payments].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  const remaining = (l: ReconListResult) => round2(l.net - l.paid)
  const put = (l: ReconListResult, x: ReconPayment, amount: number, how: MatchHow) => {
    l.paid = round2(l.paid + amount)
    l.payments.push({ id: x.id, date: x.date, amount: round2(amount), title: x.title, source: x.source, how })
  }

  // 1. dokładna kwota (jedna wypłata = jedna lista), najbliższa w czasie
  const exactTaken = new Set<string>()
  const rest: ReconPayment[] = []
  for (const x of pays) {
    if (x.amount <= 0) {
      rest.push(x)
      continue
    }
    const titled = periodFromText(x.title, x.date)
    const cands = lists.filter(
      l =>
        !exactTaken.has(l.id) &&
        l.paid === 0 &&
        Math.abs(l.net - x.amount) < EPS &&
        daysBetween(l.date, x.date) <= EXACT_WINDOW_DAYS &&
        (!titled || !l.period || l.period === titled),
    )
    if (!cands.length) {
      rest.push(x)
      continue
    }
    cands.sort((a, b) => daysBetween(a.date, x.date) - daysBetween(b.date, x.date))
    exactTaken.add(cands[0].id)
    put(cands[0], x, x.amount, 'exact')
  }

  // 2. miesiąc z tytułu, 3. FIFO
  for (const x of rest) {
    if (x.amount <= 0) {
      unassigned.push({ ...x, amount: round2(x.amount), reason: 'refund' })
      continue
    }
    const titled = periodFromText(x.title, x.date)
    if (titled) {
      const forPeriod = lists.filter(l => l.period === titled)
      if (!forPeriod.length) {
        unassigned.push({ ...x, amount: round2(x.amount), reason: 'no_list', period: titled })
        continue
      }
      const target = forPeriod.find(l => remaining(l) > EPS) ?? forPeriod[forPeriod.length - 1]
      put(target, x, x.amount, 'title')
      continue
    }
    let left = round2(x.amount)
    for (const l of lists) {
      if (left <= EPS) break
      const r = remaining(l)
      if (r <= EPS) continue
      const part = Math.min(r, left)
      put(l, x, part, 'fifo')
      left = round2(left - part)
    }
    if (left > EPS) unassigned.push({ ...x, amount: left, reason: 'surplus' })
  }

  for (const l of lists) l.diff = round2(l.paid - l.net)
  const due = round2(lists.reduce((s, l) => s + l.due, 0))
  const deductions = round2(lists.reduce((s, l) => s + l.deductions, 0))
  const paid = round2(pays.reduce((s, x) => s + x.amount, 0))
  const net = round2(due - deductions)
  return { key: p.key, name: p.name, due, deductions, net, paid, diff: round2(paid - net), lists, unassigned }
}

export function reconcileAll(people: ReconPersonInput[]): { people: ReconPersonResult[]; totals: ReconTotals } {
  const out = people.map(reconcilePerson).sort((a, b) => b.diff - a.diff || a.name.localeCompare(b.name, 'pl'))
  const over = out.filter(p => p.diff > EPS)
  const under = out.filter(p => p.diff < -EPS)
  return {
    people: out,
    totals: {
      people: out.length,
      overpaidPeople: over.length,
      overpaid: round2(over.reduce((s, p) => s + p.diff, 0)),
      underpaidPeople: under.length,
      underpaid: round2(under.reduce((s, p) => s + p.diff, 0)),
      lists: out.reduce((s, p) => s + p.lists.length, 0),
      unassigned: out.reduce((s, p) => s + p.unassigned.length, 0),
    },
  }
}

// ───────────────────────── wydruk konta 231 (Excel / CSV) ─────────────────────────

/** Liczba z komórki: 1234.5, „1 234,50”, „-12,00”. Puste i tekst → null. */
export function cellNumber(c: Cell): number | null {
  if (typeof c === 'number') return Number.isFinite(c) ? c : null
  if (typeof c !== 'string') return null
  const s = c.replace(/[\s ]/g, '').replace(/zł|pln|€|eur|kč|грн/gi, '')
  if (!/^-?\d+(?:[.,]\d+)?$/.test(s) && !/^-?\d{1,3}(?:[ .]\d{3})*(?:,\d+)?$/.test(s)) return null
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
  return Number.isFinite(n) ? n : null
}

/** Data z komórki: 5.07.2026, 05-07-2026, 2026-07-05, liczba seryjna Excela, Date. */
export function cellDate(c: Cell): string | null {
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : c.toISOString().slice(0, 10)
  if (typeof c === 'number') {
    if (c < 20000 || c > 80000) return null
    return new Date(Date.UTC(1899, 11, 30) + Math.round(c) * dayMs).toISOString().slice(0, 10)
  }
  if (typeof c !== 'string') return null
  const s = c.trim()
  let m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  return null
}

const txt = (c: Cell) => (c === null || c === undefined ? '' : c instanceof Date ? '' : String(c).trim())

/** Miesiąc listy z numeru dokumentu: „LP/2026/07/1”, „L1/07/2026/…”. */
export function periodFromDoc(doc: string): string | null {
  let m = doc.match(/(20\d\d)\/(\d\d)(?!\d)/)
  if (m && +m[2] >= 1 && +m[2] <= 12) return `${m[1]}-${m[2]}`
  m = doc.match(/(?:^|\/|\D)(\d\d)\/(20\d\d)/)
  if (m && +m[1] >= 1 && +m[1] <= 12) return `${m[2]}-${m[1]}`
  return null
}

export interface LedgerColumns {
  account: number
  wn: number
  ma: number
  date: number
  doc: number
  desc: number
  contra: number
  source: number
}

export interface LedgerParse {
  people: ReconPersonInput[]
  columns: LedgerColumns
  /** Wiersze konta rozrachunków z pracownikami, które zostały przeczytane. */
  rows: number
  /** Konto (prefiks), które przeczytano, np. „231”. */
  accountPrefix: string
}

const ACCOUNT_RE = /^\d{3}(?:-[\p{L}\p{N}_.]+)+$/u

function headerColumns(rows: Cell[][]): { at: number; cols: Partial<LedgerColumns> } | null {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const h = rows[i].map(c => txt(c).toLowerCase())
    const find = (re: RegExp, not?: RegExp) => h.findIndex(x => re.test(x) && !(not && not.test(x)))
    const wn = find(/^(kwota\s*)?wn$|winien|^debet|^md$|^má dať|^дебет|^дт$/)
    const ma = find(/^(kwota\s*)?ma$|^kwota ma|^dal$|^d$|^kredyt|^credit|^кредит|^кт$/)
    if (wn < 0 || ma < 0) continue
    return {
      at: i,
      cols: {
        wn,
        ma,
        account: find(/^konto|^účet|^рахунок|^account/, /przeciw|protiúčet|кореспонд|^кор/),
        contra: find(/przeciw|protiúčet|кореспонд|^кор/),
        date: find(/data|dátum|datum|дата|date/),
        doc: find(/dokument|dowód|doklad|документ|^nr/),
        desc: find(/opis|treść|tytuł|popis|опис|зміст/),
        source: find(/rejestr|dziennik|źródło|denník|журнал/),
      },
    }
  }
  return null
}

/** Kolumny bez nagłówka – po zawartości (eksport „Zapisy księgowe”: konto, kwoty Wn/Ma obok siebie, data). */
function guessColumns(rows: Cell[][], prefix: string): Partial<LedgerColumns> {
  const n = Math.max(0, ...rows.slice(0, 400).map(r => r.length))
  const sample = rows.slice(0, 400)
  const score = (f: (c: Cell) => boolean) =>
    Array.from({ length: n }, (_, j) => sample.reduce((s, r) => s + (f(r[j]) ? 1 : 0), 0))
  const acc = score(c => txt(c).startsWith(prefix + '-') || txt(c) === prefix)
  const account = acc.indexOf(Math.max(...acc))
  const anyAcc = score(c => ACCOUNT_RE.test(txt(c)))
  const contra = anyAcc.findIndex((v, j) => j !== account && v > 0)
  const num = score(c => cellNumber(c) !== null && !cellDate(c))
  // Wn i Ma: pierwsza para sąsiednich kolumn liczbowych za kontem
  let wn = -1
  for (let j = 0; j < n - 1; j++) if (j !== account && num[j] > 0 && num[j + 1] > 0 && wn < 0) wn = j
  const dates = score(c => !!cellDate(c) && typeof c !== 'number')
  const date = dates.indexOf(Math.max(...dates))
  const src = score(c => /^[\p{Lu}]{2,}\/\d+/u.test(txt(c)))
  const source = Math.max(...src) > 0 ? src.indexOf(Math.max(...src)) : -1
  const docs = score(c => /\/\d{2}\/20\d\d|20\d\d\/\d{2}/.test(txt(c)) && txt(c).length < 40)
  const doc = docs.findIndex((v, j) => v > 0 && j !== source && j !== date)
  const lens = Array.from({ length: n }, (_, j) => sample.reduce((s, r) => s + txt(r[j]).length, 0))
  let desc = -1
  for (let j = 0; j < n; j++)
    if (![account, contra, wn, wn + 1, date, source, doc].includes(j) && (desc < 0 || lens[j] > lens[desc])) desc = j
  return { account, contra, wn, ma: wn >= 0 ? wn + 1 : -1, date, source, doc, desc }
}

/** Imię i nazwisko z analitycznego konta: „231-1-KOWALSKI_JAN” → „Kowalski Jan”. */
export function nameFromAccount(acc: string): string {
  const parts = acc.split('-')
  const tail = parts.slice(2).join(' ') || parts.slice(1).join(' ')
  const t = tail.replace(/[_.]+/g, ' ').trim()
  if (!t || /^\d+$/.test(t)) return acc
  return t.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
}

export interface LedgerOptions {
  /** Konto rozrachunków z pracownikami: PL 231, SK 331, UA 661. */
  account: string
  /** Konto przeciwstawne naliczenia wynagrodzeń (koszty): PL 404, SK 521, UA 23/91/92/93/94. */
  payrollContra: RegExp
}

export const LEDGER_PL: LedgerOptions = { account: '231', payrollContra: /^404/ }

const isPayrollRow = (source: string, contra: string, o: LedgerOptions) =>
  /^(p[łl]ace|lp|lista|plat|mzd|зарп|зп|відом)/i.test(source) || o.payrollContra.test(contra)

/**
 * Wydruk konta rozrachunków z pracownikami (PL 231) z programu księgowego → osoby z listami i wypłatami.
 * Wiersz z dziennika płac (albo z kontem przeciwstawnym kosztów wynagrodzeń, PL 404): Ma = należne z listy, Wn = potrącenie z listy.
 * Pozostałe wiersze (bank, kasa): Wn = wypłata, Ma = wpłata od osoby.
 */
export function parseLedger(rows: Cell[][], opts: LedgerOptions = LEDGER_PL): LedgerParse {
  const accountPrefix = opts.account
  const head = headerColumns(rows)
  const guessed = guessColumns(head ? rows.slice(head.at + 1) : rows, accountPrefix)
  const c: LedgerColumns = {
    account: head?.cols.account ?? -1,
    wn: head?.cols.wn ?? -1,
    ma: head?.cols.ma ?? -1,
    date: head?.cols.date ?? -1,
    doc: head?.cols.doc ?? -1,
    desc: head?.cols.desc ?? -1,
    contra: head?.cols.contra ?? -1,
    source: head?.cols.source ?? -1,
  }
  for (const k of Object.keys(c) as (keyof LedgerColumns)[]) if (c[k] < 0) c[k] = guessed[k] ?? -1
  if (c.account < 0 || c.wn < 0 || c.ma < 0) throw new Error(`no-columns:${accountPrefix}`)

  const people = new Map<string, ReconPersonInput & { lists: Map<string, ReconDue> }>()
  let read = 0
  rows.slice(head ? head.at + 1 : 0).forEach((r, i) => {
    const acc = txt(r[c.account])
    if (!acc.startsWith(accountPrefix)) return
    const wn = cellNumber(r[c.wn]) ?? 0
    const ma = cellNumber(r[c.ma]) ?? 0
    if (!wn && !ma) return
    const date = (c.date >= 0 && cellDate(r[c.date])) || ''
    if (!date) return
    read++
    const source = c.source >= 0 ? txt(r[c.source]) : ''
    const contra = c.contra >= 0 ? txt(r[c.contra]) : ''
    const doc = (c.doc >= 0 && txt(r[c.doc])) || source || `wiersz ${i + 1}`
    const desc = c.desc >= 0 ? txt(r[c.desc]) : ''
    let p = people.get(acc)
    if (!p) {
      p = { key: acc, name: nameFromAccount(acc), dues: [], payments: [], lists: new Map() }
      people.set(acc, p)
    }
    if (isPayrollRow(source, contra, opts)) {
      let l = p.lists.get(doc)
      if (!l) {
        l = { id: `${acc}|${doc}`, period: periodFromDoc(doc), date, label: doc, kind: null, due: 0, deductions: 0 }
        p.lists.set(doc, l)
        p.dues.push(l)
      }
      if (date < l.date) l.date = date
      l.due = round2(l.due + ma)
      l.deductions = round2(l.deductions + wn)
      if (ma && opts.payrollContra.test(contra)) l.kind = contra
    } else {
      p.payments.push({
        id: `${acc}|${i}`,
        date,
        amount: round2(wn - ma),
        title: desc || doc,
        source: source || doc,
      })
    }
  })
  return {
    people: [...people.values()].map(({ lists: _l, ...p }) => p),
    columns: c,
    rows: read,
    accountPrefix,
  }
}
