/**
 * Silnik uczenia MiSK – etap E: testy regresji na przypadkach wzorcowych (Accounting Intelligence 360, pkt 7).
 *
 * Przypadek wzorcowy = zanonimizowane dane wejściowe + oczekiwany wynik, zatwierdzone przez człowieka.
 * Program liczy wynik tą samą funkcją, co w księgach, i porównuje go z oczekiwanym. Przypadki bez automatycznego
 * sprawdzenia (brak funkcji dla reguły) są pomijane i liczone osobno – nigdy nie są „zaliczone” na wyrost.
 */
import { splitRyczaltRevenue, type RyczaltEntry, type RyczaltSplitOptions } from '@/lib/ryczalt/pkt4'

export interface Evaluator {
  label: string
  /** przykład danych wejściowych do formularza */
  example: { input: unknown; expected: unknown }
  run: (input: unknown) => unknown
}

const asObj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}

export const REGRESSION_EVALUATORS: Record<string, Evaluator> = {
  'RYCZALT-PODZIAL': {
    label: 'Ryczałt: podział przychodów na stawki (próg 100 000 грн, podmioty powiązane)',
    example: {
      input: {
        entries: [
          { id: 'a', date: '2027-03-01', amount: 90000, kind: 'pkt4', related: false },
          { id: 'b', date: '2027-04-01', amount: 20000, kind: 'pkt4', related: false },
        ],
        opts: { year: 2027 },
      },
      expected: { byRate: { '8.5': 100000, '12.5': 10000 }, proposals: 0, blockers: 0 },
    },
    run: input => {
      const i = asObj(input)
      const r = splitRyczaltRevenue(
        (i.entries ?? []) as RyczaltEntry[],
        asObj(i.opts) as unknown as RyczaltSplitOptions,
      )
      return { byRate: r.byRate, proposals: r.proposals.length, blockers: r.blockers.length }
    },
  },
}

/** Częściowe porównanie: każdy klucz z oczekiwanego musi się zgadzać (liczby z dokładnością do 1 grosza). */
export function matchesExpected(actual: unknown, expected: unknown): boolean {
  if (typeof expected === 'number') return typeof actual === 'number' && Math.abs(actual - expected) < 0.005
  if (Array.isArray(expected))
    return (
      Array.isArray(actual) &&
      actual.length === expected.length &&
      expected.every((e, i) => matchesExpected(actual[i], e))
    )
  if (expected && typeof expected === 'object') {
    if (!actual || typeof actual !== 'object') return false
    return Object.entries(expected).every(([k, v]) => matchesExpected((actual as Record<string, unknown>)[k], v))
  }
  return actual === expected
}

export interface ReferenceCase {
  id: string
  title: string
  rule_code: string | null
  input: unknown
  expected: unknown
}

export interface RegressionResult {
  id: string
  title: string
  status: 'zaliczony' | 'blad' | 'pominiety'
  actual?: unknown
  note?: string
}

export function runRegression(cases: ReferenceCase[]): {
  cases: number
  passed: number
  failed: number
  skipped: number
  results: RegressionResult[]
} {
  const results: RegressionResult[] = cases.map(c => {
    const ev = c.rule_code ? REGRESSION_EVALUATORS[c.rule_code] : undefined
    if (!ev)
      return { id: c.id, title: c.title, status: 'pominiety', note: 'brak automatycznego sprawdzenia dla tej reguły' }
    try {
      const actual = ev.run(c.input)
      return { id: c.id, title: c.title, status: matchesExpected(actual, c.expected) ? 'zaliczony' : 'blad', actual }
    } catch (e) {
      return {
        id: c.id,
        title: c.title,
        status: 'blad',
        note: `błąd obliczenia: ${(e as Error).message}`.slice(0, 300),
      }
    }
  })
  return {
    cases: results.length,
    passed: results.filter(r => r.status === 'zaliczony').length,
    failed: results.filter(r => r.status === 'blad').length,
    skipped: results.filter(r => r.status === 'pominiety').length,
    results,
  }
}

/**
 * Kalibracja na niezależnym zbiorze: decyzje, które sprawdził niezależnie specjalista, kontrola, audyt albo test
 * (nie księgowa). Porównuje deklarowaną pewność z odsetkiem potwierdzonych. ECE liczony od 30 przypadków.
 */
export function calibrationReport(rows: { confidence: number | null; label: string | null; confirmed: boolean }[]) {
  const scored = rows.filter(r => r.confidence != null && Number.isFinite(r.confidence)) as {
    confidence: number
    label: string | null
    confirmed: boolean
  }[]
  const edges = [0, 0.2, 0.4, 0.6, 0.8, 1]
  const bins = edges.slice(0, -1).map((lo, i) => {
    const hi = edges[i + 1]
    const last = i === edges.length - 2
    const inBin = scored.filter(r => r.confidence >= lo && (last ? r.confidence <= hi : r.confidence < hi))
    const n = inBin.length
    return {
      from: lo,
      to: hi,
      n,
      confirmed: inBin.filter(r => r.confirmed).length,
      avgConfidence: n ? inBin.reduce((s, r) => s + r.confidence, 0) / n : null,
    }
  })
  const N = scored.length
  const ece =
    N >= 30
      ? Math.round(
          bins.reduce((s, b) => (b.n ? s + (b.n / N) * Math.abs(b.confirmed / b.n - (b.avgConfidence ?? 0)) : s), 0) *
            10000,
        ) / 10000
      : null
  const byLabel = ['wysoki', 'średni', 'niski'].map(l => {
    const r = rows.filter(x => x.label === l)
    return { label: l, n: r.length, confirmed: r.filter(x => x.confirmed).length }
  })
  return { n: N, total: rows.length, ece, bins, byLabel }
}
