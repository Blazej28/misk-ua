/**
 * „MiSKa czuwa” (od 16.12.2026): wyłapuje, czego mogło zabraknąć w miesiącu.
 * - sprzedaż: odbiorca, któremu firma wystawiała faktury regularnie, a w tym miesiącu nie dostał żadnej
 *   albo dostał wyraźnie mniej („zawsze 14 faktur, teraz 2”),
 * Od 19.12.2026 tylko sprzedaż: brak faktury kosztowej nie jest alarmem (faktury zakupowe i tak przychodzą z KSeF,
 * a alarmy o nich tylko zaśmiecały ekran). Rodzaj 'cost' zostaje w typach dla starych wyciszeń, ale nie daje alertów.
 * Od 30.12.2026 na ekranie jako „MiSKa proponuje”: zamiast opisu alarmu krótka propozycja z kwotą i jednym przyciskiem.
 * Czyste funkcje – dane z bazy podaje lib/czuwanie/server.ts.
 */

export type CzuwanieKind = 'sale' | 'cost'

export interface CzuwanieDoc {
  kind: CzuwanieKind
  /** NIP kontrahenta (odbiorcy przy sprzedaży, dostawcy przy kosztach) */
  nip: string | null
  name: string
  /** data wystawienia RRRR-MM-DD */
  date: string
  /** brutto w PLN */
  gross: number
  /** faktura, z której da się zrobić kopię („Wystaw jak ostatnio”) */
  ref?: CzuwanieRef
}

export interface CzuwanieRef {
  id: string
  source: 'app' | 'ksef'
}

export interface CzuwanieAlert {
  kind: CzuwanieKind
  /** klucz kontrahenta: „nip:1234567890” albo „nazwa:abc” */
  key: string
  name: string
  nip: string | null
  type: 'missing' | 'drop'
  month: string
  /** średnio faktur w miesiącu, w którym kontrahent był (z poprzednich miesięcy) */
  usualCount: number
  /** faktur w sprawdzanym miesiącu */
  count: number
  /** w ilu z ostatnich miesięcy był */
  presentIn: number
  lookback: number
  /** zwykła kwota brutto w miesiącu (średnia) */
  usualGross: number
  /** typowy dzień wystawienia (mediana) */
  usualDay: number
  /** o ile mniej brutto niż zwykle (tyle może brakować w tym miesiącu) */
  missingGross: number
  /** liczba faktur w kolejnych miesiącach, od najstarszego do sprawdzanego */
  history: { month: string; count: number }[]
  /** ostatnia faktura dla tego odbiorcy, którą można skopiować */
  last: CzuwanieRef | null
}

export const LOOKBACK = 4
/** w ilu z ostatnich LOOKBACK miesięcy kontrahent musi być, żeby uznać go za stałego */
export const MIN_PRESENT = 3
/** spadek: tylko kontrahenci z co najmniej tyloma fakturami w miesiącu i spadek do tego ułamka */
export const DROP_MIN_USUAL = 4
export const DROP_RATIO = 0.35
/** w bieżącym miesiącu brak zgłaszamy dopiero tyle dni po zwykłym dniu wystawienia */
export const GRACE_DAYS = 5

export const normNip = (v: string | null | undefined) => String(v ?? '').replace(/\D/g, '')

export function counterpartyKey(nip: string | null | undefined, name: string): string {
  const n = normNip(nip)
  if (n.length >= 8) return `nip:${n}`
  const clean = name
    .toLowerCase()
    .replace(/["„”'`.,]/g, ' ')
    .replace(/\b(sp|z|o|oo|spółka|spolka|s|a|sa|sc|j|k)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return clean ? `nazwa:${clean}` : ''
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Alerty dla miesiąca `month`.
 * @param today RRRR-MM-DD – gdy sprawdzany miesiąc jeszcze trwa, brak zgłaszamy dopiero po zwykłym dniu
 *   wystawienia + GRACE_DAYS, a spadku nie zgłaszamy wcale (miesiąc niepełny).
 * @param dismissed klucze „kind|key” wyciszone przez użytkownika
 */
export function detectAlerts(
  docs: CzuwanieDoc[],
  month: string,
  today: string,
  dismissed: Set<string> = new Set(),
): CzuwanieAlert[] {
  const prev = Array.from({ length: LOOKBACK }, (_, i) => shiftMonth(month, -(i + 1)))
  const window = new Set([month, ...prev])
  type Agg = {
    kind: CzuwanieKind
    key: string
    name: string
    nip: string | null
    byMonth: Map<string, number>
    gross: Map<string, number>
    days: number[]
    last: { date: string; ref: CzuwanieRef } | null
  }
  const agg = new Map<string, Agg>()
  for (const d of docs) {
    if (d.kind !== 'sale') continue
    const m = d.date.slice(0, 7)
    if (!window.has(m)) continue
    const key = counterpartyKey(d.nip, d.name)
    if (!key) continue
    const id = `${d.kind}|${key}`
    let a = agg.get(id)
    if (!a) {
      a = {
        kind: d.kind,
        key,
        name: d.name,
        nip: normNip(d.nip) || null,
        byMonth: new Map(),
        gross: new Map(),
        days: [],
        last: null,
      }
      agg.set(id, a)
    }
    a.byMonth.set(m, (a.byMonth.get(m) ?? 0) + 1)
    a.gross.set(m, (a.gross.get(m) ?? 0) + (Number(d.gross) || 0))
    if (d.ref && (!a.last || d.date >= a.last.date)) a.last = { date: d.date, ref: d.ref }
    if (m !== month) a.days.push(Number(d.date.slice(8, 10)) || 1)
  }

  const running = today.slice(0, 7) === month
  const todayDay = Number(today.slice(8, 10)) || 1
  const future = today.slice(0, 7) < month
  if (future) return []

  const out: CzuwanieAlert[] = []
  for (const [id, a] of agg) {
    if (dismissed.has(id)) continue
    const present = prev.filter(m => (a.byMonth.get(m) ?? 0) > 0)
    if (present.length < MIN_PRESENT) continue
    // stały kontrahent musi być też w jednym z dwóch ostatnich miesięcy (inaczej współpraca już się skończyła)
    if (!(a.byMonth.get(prev[0]) || a.byMonth.get(prev[1]))) continue
    const counts = present.map(m => a.byMonth.get(m) ?? 0)
    const usualCount = round2(counts.reduce((s, n) => s + n, 0) / counts.length)
    const usualGross = round2(present.reduce((s, m) => s + (a.gross.get(m) ?? 0), 0) / present.length)
    const usualDay = median(a.days)
    const count = a.byMonth.get(month) ?? 0
    const base = {
      kind: a.kind,
      key: a.key,
      name: a.name,
      nip: a.nip,
      month,
      usualCount,
      count,
      presentIn: present.length,
      lookback: LOOKBACK,
      usualGross,
      usualDay,
      missingGross: Math.max(0, round2(usualGross - (a.gross.get(month) ?? 0))),
      history: [...prev]
        .reverse()
        .concat(month)
        .map(m => ({ month: m, count: a.byMonth.get(m) ?? 0 })),
      last: a.last?.ref ?? null,
    }
    if (count === 0) {
      if (running && todayDay <= Math.min(usualDay + GRACE_DAYS, 28)) continue
      out.push({ ...base, type: 'missing' })
    } else if (!running && usualCount >= DROP_MIN_USUAL && count <= usualCount * DROP_RATIO) {
      out.push({ ...base, type: 'drop' })
    }
  }
  // Najpierw odbiorcy z większymi kwotami
  return out.sort((x, y) => y.usualGross - x.usualGross)
}

const plCount = (n: number, one: string, few: string, many: string) => {
  const r = Math.round(n)
  if (r === 1) return one
  const d = r % 10
  const t = r % 100
  return d >= 2 && d <= 4 && (t < 10 || t >= 20) ? few : many
}

const fmtN = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','))

/** „1 faktura”, „2 faktury”, „14 faktur” */
export const invoicesPl = (n: number) => `${fmtN(n)} ${plCount(n, 'faktura', 'faktury', 'faktur')}`

/** Kwota orientacyjna, bez groszy: „1 230 zł”. */
export const aboutPln = (v: number) =>
  `${Math.round(v)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0грн`

export const missingTotal = (alerts: CzuwanieAlert[]) => round2(alerts.reduce((s, a) => s + a.missingGross, 0))

/** Same konkrety pod nazwą odbiorcy, np. „zwykle ok. 1 230 zł, do 5. dnia” albo „2 z ok. 14 faktur, mniej o ok. 6 000 zł”. */
export function alertFacts(a: CzuwanieAlert): string {
  if (a.type === 'drop')
    return `${a.count} z ok. ${invoicesPl(Math.round(a.usualCount))}${a.missingGross >= 1 ? `, mniej o ok. ${aboutPln(a.missingGross)}` : ''}`
  const n = Math.round(a.usualCount)
  return [
    `zwykle ${n > 1 ? `${invoicesPl(n)}, ` : ''}${a.usualGross >= 1 ? `ok. ${aboutPln(a.usualGross)}` : ''}`.replace(
      /, $/,
      '',
    ),
    `ok. ${a.usualDay}. dnia miesiąca`,
  ]
    .filter(x => x.trim() !== 'zwykle')
    .join(', ')
}

/** Jedna linia w wiadomości do klienta. */
export const alertText = (a: CzuwanieAlert): string =>
  `${a.name}: ${a.type === 'drop' ? '' : 'brak faktury, '}${alertFacts(a)}`

/** Nowa faktura dla tego odbiorcy: kopia ostatniej, a gdy jej nie ma – pusta z wpisanym nabywcą. */
export function newInvoiceHref(a: CzuwanieAlert): string {
  if (a.last) return `/invoices/new?kopia=${a.last.id}${a.last.source === 'ksef' ? '&zrodlo=ksef' : ''}`
  return a.nip ? `/invoices/new?nabywca=${a.nip}` : '/invoices/new'
}

/** Pytanie do klienta (Wiadomości) dla alertów jednej firmy. */
export function askClientText(alerts: CzuwanieAlert[], monthLabel: string): { subject: string; body: string } {
  return {
    subject: `Czy coś się zmieniło? Faktury za ${monthLabel}`,
    body: [
      `Dzień dobry,`,
      ``,
      `czy za ${monthLabel} mają być jeszcze faktury sprzedaży dla:`,
      ...alerts.map(a => `• ${alertText(a)}`),
      ``,
      `Jeśli tak, proszę je wystawić albo przesłać zdjęcie w aplikacji. Jeśli nie, wystarczy krótka odpowiedź.`,
    ].join('\n'),
  }
}
