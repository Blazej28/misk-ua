/**
 * Silnik uczenia MiSK – etap C: rzeczywista skuteczność podpowiedzi (bez bazy, testowane jednostkowo).
 *
 * Dwie osobne miary – NIE łączymy ich:
 * - zgodność z księgowymi: jak księgowe przyjęły propozycję (Zatwierdź / Popraw / Odrzuć); księgowa też może się mylić,
 * - skuteczność potwierdzona niezależnie: tylko przypadki sprawdzone przez specjalistę, kontrolę, audyt albo test.
 * Przypadek liczymy raz, wg obowiązującej (ostatniej w łańcuchu korekt) decyzji.
 */

export interface StatDecision {
  id: string
  case_id: string | null
  proposal_key: string
  company_id: string
  area: string
  document_type?: string | null
  model_version?: string | null
  case_type?: string | null
  ai_confidence_label?: string | null
  decision: string
  supersedes_id?: string | null
  decided_at: string
}
export interface StatOutcome {
  decision_id: string
  kind: string
  source: string
}

export interface Bucket {
  key: string
  proposals: number
  approved: number
  corrected: number
  rejected: number
  consultation: number
  errorsAfterApproval: number
  /** zatwierdzone bez zmian / (zatwierdzone + poprawione + odrzucone); konsultacje poza mianownikiem */
  accountantAgreement: number | null
  independentChecked: number
  independentConfirmed: number
  /** potwierdzone / sprawdzone niezależnie (null – nic nie sprawdzono) */
  independentAccuracy: number | null
}

export type Dimension = 'area' | 'document_type' | 'model_version' | 'case_type' | 'ai_confidence_label'

export interface Stats {
  total: Bucket
  by: Record<Dimension, Bucket[]>
}

const empty = (key: string): Bucket => ({
  key,
  proposals: 0,
  approved: 0,
  corrected: 0,
  rejected: 0,
  consultation: 0,
  errorsAfterApproval: 0,
  accountantAgreement: null,
  independentChecked: 0,
  independentConfirmed: 0,
  independentAccuracy: null,
})

const ratio = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 1000 : null)

function finish(b: Bucket): Bucket {
  return {
    ...b,
    accountantAgreement: ratio(b.approved, b.approved + b.corrected + b.rejected),
    independentAccuracy: ratio(b.independentConfirmed, b.independentChecked),
  }
}

/** Obowiązująca decyzja dla każdego przypadku (ostatnia w łańcuchu korekt, a bez łańcucha – najnowsza). */
export function currentPerCase<T extends StatDecision>(rows: T[]): { current: T; chain: T[] }[] {
  const replaced = new Set(rows.map(r => r.supersedes_id).filter(Boolean) as string[])
  const byCase = new Map<string, T[]>()
  for (const r of rows) {
    const k = `${r.company_id}|${r.case_id ?? r.proposal_key}`
    byCase.set(k, [...(byCase.get(k) ?? []), r])
  }
  return [...byCase.values()].map(chain => {
    const live = chain.filter(r => !replaced.has(r.id))
    const pool = live.length ? live : chain
    const current = pool.reduce((a, b) => (b.decided_at > a.decided_at ? b : a))
    return { current, chain }
  })
}

export function decisionStats(rows: StatDecision[], outcomes: StatOutcome[]): Stats {
  const outBy = new Map<string, StatOutcome[]>()
  for (const o of outcomes) outBy.set(o.decision_id, [...(outBy.get(o.decision_id) ?? []), o])
  const total = empty('Razem')
  const dims: Dimension[] = ['area', 'document_type', 'model_version', 'case_type', 'ai_confidence_label']
  const maps = Object.fromEntries(dims.map(d => [d, new Map<string, Bucket>()])) as Record<
    Dimension,
    Map<string, Bucket>
  >

  for (const { current, chain } of currentPerCase(rows)) {
    const outs = chain.flatMap(r => outBy.get(r.id) ?? [])
    const add = (b: Bucket) => {
      b.proposals++
      if (current.decision === 'zatwierdz') b.approved++
      else if (current.decision === 'popraw') b.corrected++
      else if (current.decision === 'odrzuc') b.rejected++
      else if (current.decision === 'konsultacja') b.consultation++
      if (outs.some(o => o.kind === 'blad_po_zatwierdzeniu')) b.errorsAfterApproval++
      const indep = outs.filter(
        o => o.source !== 'ksiegowa' && (o.kind === 'potwierdzona' || o.kind === 'zakwestionowana'),
      )
      if (indep.length) {
        b.independentChecked++
        // ostatnie niezależne ustalenie rozstrzyga
        if (indep[indep.length - 1].kind === 'potwierdzona') b.independentConfirmed++
      }
    }
    add(total)
    for (const d of dims) {
      const key = String(current[d] ?? '—')
      const m = maps[d]
      if (!m.has(key)) m.set(key, empty(key))
      add(m.get(key)!)
    }
  }
  const by = Object.fromEntries(
    dims.map(d => [d, [...maps[d].values()].map(finish).sort((a, b) => b.proposals - a.proposals)]),
  ) as Record<Dimension, Bucket[]>
  return { total: finish(total), by }
}

/** Najmniejsza liczba przypadków, od której pokazujemy procent (Accounting Intelligence 360, pkt 5). */
export const MIN_CASES_FOR_PERCENT = 30

/** Przedział Wilsona 95% dla k sukcesów na n prób. */
export function wilsonInterval(k: number, n: number): [number, number] | null {
  if (n <= 0) return null
  const z = 1.96
  const p = k / n
  const den = 1 + (z * z) / n
  const mid = (p + (z * z) / (2 * n)) / den
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den
  return [Math.max(0, mid - half), Math.min(1, mid + half)]
}

/**
 * Skuteczność bez fałszywej precyzji: poniżej 30 przypadków tylko „k z n”, od 30 procent z przedziałem 95%.
 */
export function rateText(k: number, n: number): string {
  if (n <= 0) return '—'
  if (n < MIN_CASES_FOR_PERCENT) return `${k} z ${n} (za mało przypadków na procent)`
  const [lo, hi] = wilsonInterval(k, n)!
  const r = (v: number) => Math.round(v * 100)
  return `${r(k / n)}% (przedział 95%: ${r(lo)}–${r(hi)}%, ${n} przypadków)`
}
