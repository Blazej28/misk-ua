/**
 * MISK-006 – ankieta wartości produktu. Czysta logika (bez bazy i przeglądarki), testowana w tests/value-survey.test.ts.
 *
 * - licznik aktywnego czasu działa tylko w koncie demo i w trybie testowym (NEXT_PUBLIC_DEMO_MODE=true),
 *   tylko u Właściciela firmy; zwykłe konta nie wysyłają ani nie zapisują nic,
 * - po 5 h aktywnej pracy pokazujemy ankietę; „Później” przesuwa ją o 1 h aktywnego czasu,
 * - po wypełnieniu ankieta nie pokazuje się już nigdy (completed_at),
 * - statystyki dla superadmina: średnia i mediana cen, wyniki wg branż, ranking potrzeb.
 */
import { SURVEY_TEXTS } from './texts'

export const SURVEY_THRESHOLD_SECONDS = 5 * 60 * 60
export const SURVEY_SNOOZE_SECONDS = 60 * 60
/** Najwięcej sekund przyjmowanych w jednym zgłoszeniu (przeglądarka wysyła co minutę). */
export const SURVEY_MAX_PING_SECONDS = 90
export const SURVEY_TEXT_MAX = 2000

export type SurveyMode = 'demo' | 'test'

/** Czy w tym koncie mierzymy czas: tylko sesja demo albo tryb testowy aplikacji, nigdy superadmin ani „Widok jako”. */
export function surveyMode(opts: {
  demoSession: boolean
  testMode: boolean
  superAdmin: boolean
  preview: boolean
}): SurveyMode | null {
  if (opts.superAdmin || opts.preview) return null
  if (opts.demoSession) return 'demo'
  if (opts.testMode) return 'test'
  return null
}

/** Sekundy z jednego zgłoszenia: liczba całkowita 0..90 i nie więcej, niż minęło od poprzedniego zgłoszenia (+15 s zapasu). */
export function clampPingSeconds(raw: unknown, lastPingAt: string | null | undefined, now = Date.now()): number {
  let s = Math.floor(Number(raw) || 0)
  s = Math.max(0, Math.min(SURVEY_MAX_PING_SECONDS, s))
  if (lastPingAt) {
    const elapsed = Math.floor((now - Date.parse(lastPingAt)) / 1000) + 15
    if (Number.isFinite(elapsed)) s = Math.min(s, Math.max(0, elapsed))
  }
  return s
}

export interface SurveyState {
  active_seconds: number
  next_show_seconds: number
  completed_at: string | null
}

/** Czy pokazać ankietę teraz. */
export function isSurveyDue(s: SurveyState | null | undefined): boolean {
  if (!s || s.completed_at) return false
  return s.active_seconds >= Math.max(SURVEY_THRESHOLD_SECONDS, s.next_show_seconds || 0)
}

/** Po „Później”: następne pokazanie po kolejnej godzinie aktywnego korzystania. */
export function snoozedNextShow(activeSeconds: number): number {
  return Math.max(SURVEY_THRESHOLD_SECONDS, activeSeconds) + SURVEY_SNOOZE_SECONDS
}

// ── Moduły (pytanie 2) ──────────────────────────────────────────────────────────

/** Moduł aplikacji z adresu panelu (najdłuższy pasujący prefiks). */
export function moduleForPath(path: string): string | null {
  let best: { key: string; len: number } | null = null
  for (const m of SURVEY_TEXTS.modules) {
    for (const p of m.paths) {
      if (path === p || path.startsWith(p + '/')) {
        if (!best || p.length > best.len) best = { key: m.key, len: p.length }
      }
    }
  }
  return best?.key ?? null
}

/** Moduły używane przez osobę (z dziennych sum aktywności), od najdłużej używanego. */
export function usedModules(rows: { path: string; seconds: number }[]): string[] {
  const sum = new Map<string, number>()
  for (const r of rows) {
    const k = moduleForPath(r.path)
    if (!k || !(r.seconds > 0)) continue
    sum.set(k, (sum.get(k) ?? 0) + r.seconds)
  }
  return [...sum.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
}

// ── Odpowiedzi ──────────────────────────────────────────────────────────────────

export interface SurveyAnswers {
  overall_score: number
  module_scores: Record<string, number>
  valuable_features: string[]
  valuable_other: string | null
  price_app: number | null
  price_with_accounting: number | null
  missing: string | null
  dream_feature: string | null
  industry_key: string | null
}

const text = (v: unknown) => {
  const s = typeof v === 'string' ? v.trim().slice(0, SURVEY_TEXT_MAX) : ''
  return s || null
}

/** Kwota wpisana przez osobę („120”, „99,50”, „1 200”); puste / „nie wiem” = null. */
export function parsePrice(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return null
  return Math.round(n * 100) / 100
}

/** Sprawdza i porządkuje odpowiedzi z formularza. Zwraca błąd (tekst w języku wersji) albo odpowiedzi. */
export function parseSurveyAnswers(raw: unknown): { ok: true; answers: SurveyAnswers } | { ok: false; error: string } {
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const score = Math.round(Number(b.overall_score))
  if (!(score >= 1 && score <= 10)) return { ok: false, error: SURVEY_TEXTS.errors.score }

  const moduleKeys = new Set(SURVEY_TEXTS.modules.map(m => m.key))
  const module_scores: Record<string, number> = {}
  if (b.module_scores && typeof b.module_scores === 'object') {
    for (const [k, v] of Object.entries(b.module_scores as Record<string, unknown>)) {
      const n = Math.round(Number(v))
      if (moduleKeys.has(k) && n >= 1 && n <= 5) module_scores[k] = n
    }
  }

  const featureKeys = new Set(SURVEY_TEXTS.features.map(f => f.key))
  const valuable_features = Array.isArray(b.valuable_features)
    ? [...new Set(b.valuable_features.filter((x): x is string => typeof x === 'string' && featureKeys.has(x)))]
    : []

  const industryKeys = new Set(SURVEY_TEXTS.industries.map(i => i.key))
  const industry_key = typeof b.industry_key === 'string' && industryKeys.has(b.industry_key) ? b.industry_key : null

  return {
    ok: true,
    answers: {
      overall_score: score,
      module_scores,
      valuable_features,
      valuable_other: text(b.valuable_other),
      price_app: parsePrice(b.price_app),
      price_with_accounting: parsePrice(b.price_with_accounting),
      missing: text(b.missing),
      dream_feature: text(b.dream_feature),
      industry_key,
    },
  }
}

// ── Statystyki dla superadmina ──────────────────────────────────────────────────

export function mean(xs: number[]): number | null {
  if (!xs.length) return null
  return Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 100) / 100
}

export interface PriceStats {
  answers: number
  mean: number | null
  median: number | null
  min: number | null
  max: number | null
}

export function priceStats(xs: (number | null | undefined)[]): PriceStats {
  const v = xs.map(x => (x === null || x === undefined ? NaN : Number(x))).filter(x => Number.isFinite(x))
  return {
    answers: v.length,
    mean: mean(v),
    median: median(v),
    min: v.length ? Math.min(...v) : null,
    max: v.length ? Math.max(...v) : null,
  }
}

export interface SurveyRow {
  user_id: string
  mode: string
  active_seconds: number
  first_shown_at: string | null
  dismiss_count: number
  completed_at: string | null
  overall_score: number | null
  module_scores: Record<string, number> | null
  valuable_features: string[] | null
  valuable_other: string | null
  price_app: number | string | null
  price_with_accounting: number | string | null
  currency: string | null
  missing: string | null
  dream_feature: string | null
  industry_key: string | null
}

const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? null : Number(v))

export function buildSurveyStats(rows: SurveyRow[], currency: string) {
  const done = rows.filter(r => r.completed_at && (r.currency ?? currency) === currency)
  const scores = done.map(r => r.overall_score).filter((x): x is number => typeof x === 'number')
  const distribution = Array.from({ length: 10 }, (_, i) => ({
    score: i + 1,
    count: scores.filter(s => s === i + 1).length,
  }))

  const modules = SURVEY_TEXTS.modules
    .map(m => {
      const v = done.map(r => r.module_scores?.[m.key]).filter((x): x is number => typeof x === 'number')
      return { key: m.key, label: m.label, answers: v.length, mean: mean(v) }
    })
    .filter(m => m.answers > 0)
    .sort((a, b) => (b.mean ?? 0) - (a.mean ?? 0))

  const features = SURVEY_TEXTS.features
    .map(f => ({ key: f.key, label: f.label, count: done.filter(r => r.valuable_features?.includes(f.key)).length }))
    .filter(f => f.count > 0)
    .sort((a, b) => b.count - a.count)

  const industryLabel = new Map(SURVEY_TEXTS.industries.map(i => [i.key, i.label]))
  const byInd = new Map<string, SurveyRow[]>()
  for (const r of done) {
    const k = r.industry_key || 'unknown'
    byInd.set(k, [...(byInd.get(k) ?? []), r])
  }
  const industries = [...byInd.entries()]
    .map(([key, rs]) => ({
      key,
      label: industryLabel.get(key) ?? SURVEY_TEXTS.admin.unknownIndustry,
      answers: rs.length,
      score: mean(rs.map(r => r.overall_score).filter((x): x is number => typeof x === 'number')),
      price_app: priceStats(rs.map(r => num(r.price_app))),
      price_with_accounting: priceStats(rs.map(r => num(r.price_with_accounting))),
    }))
    .sort((a, b) => b.answers - a.answers)

  return {
    currency,
    eligible: rows.length,
    shown: rows.filter(r => r.first_shown_at).length,
    completed: done.length,
    waiting: rows.filter(r => !r.completed_at && r.first_shown_at).length,
    score: { mean: mean(scores), median: median(scores), distribution },
    price_app: priceStats(done.map(r => num(r.price_app))),
    price_with_accounting: priceStats(done.map(r => num(r.price_with_accounting))),
    modules,
    features,
    industries,
  }
}

/** Propozycje (pytania 6 i 7) do grupowania przez AI. */
export function proposalsOf(
  rows: SurveyRow[],
): { id: string; user: string; kind: 'missing' | 'dream'; text: string }[] {
  const out: { id: string; user: string; kind: 'missing' | 'dream'; text: string }[] = []
  for (const r of rows) {
    if (!r.completed_at) continue
    if (r.missing) out.push({ id: `${r.user_id}:m`, user: r.user_id, kind: 'missing', text: r.missing })
    if (r.dream_feature) out.push({ id: `${r.user_id}:d`, user: r.user_id, kind: 'dream', text: r.dream_feature })
  }
  return out
}

export interface ProposalGroup {
  label: string
  summary: string
  ids: string[]
  users: number
  examples: string[]
}

/**
 * Odpowiedź AI → grupy: tylko istniejące id, każde id w jednej grupie, ranking wg liczby osób.
 * Propozycje, których AI nie przypisało, trafiają do grupy „Pozostałe”.
 */
export function normalizeGroups(
  raw: unknown,
  proposals: { id: string; user: string; text: string }[],
  otherLabel: string,
): ProposalGroup[] {
  const byId = new Map(proposals.map(p => [p.id, p]))
  const used = new Set<string>()
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { groups?: unknown })?.groups)
      ? (raw as { groups: unknown[] }).groups
      : []
  const groups: ProposalGroup[] = []
  for (const g of list as Record<string, unknown>[]) {
    const ids = (Array.isArray(g?.ids) ? g.ids : []).filter(
      (x): x is string => typeof x === 'string' && byId.has(x) && !used.has(x),
    )
    if (!ids.length) continue
    ids.forEach(i => used.add(i))
    const label = (typeof g.label === 'string' ? g.label : '').trim().slice(0, 120) || otherLabel
    const summary = (typeof g.summary === 'string' ? g.summary : '').trim().slice(0, 400)
    groups.push({
      label,
      summary,
      ids,
      users: new Set(ids.map(i => byId.get(i)!.user)).size,
      examples: ids.slice(0, 3).map(i => byId.get(i)!.text.slice(0, 200)),
    })
  }
  const rest = proposals.filter(p => !used.has(p.id))
  if (rest.length) {
    groups.push({
      label: otherLabel,
      summary: '',
      ids: rest.map(p => p.id),
      users: new Set(rest.map(p => p.user)).size,
      examples: rest.slice(0, 3).map(p => p.text.slice(0, 200)),
    })
  }
  return groups.sort(
    (a, b) =>
      (a.label === otherLabel ? 1 : 0) - (b.label === otherLabel ? 1 : 0) ||
      b.users - a.users ||
      b.ids.length - a.ids.length,
  )
}
