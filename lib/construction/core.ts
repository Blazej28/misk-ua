/**
 * Pakiet dla deweloperów i budowlanki – część bez bazy (czyste funkcje, testy: tests/construction.test.ts).
 * Plik identyczny w PL, SK i UA; teksty kraju są w ./texts.ts.
 */
import type { BudgetRow } from '@/lib/invoicing/project-budget-core'
import { ALERT_T, CONSTR_WA, fmtDate, fmtMoney, type AlertCode } from './texts'
import { noFormula } from '@/lib/security/csv-safe'

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

// ─── Dziennik budowy ──────────────────────────────────────────────────────────

export const DIARY_KINDS = ['progress', 'problem', 'delivery', 'inspection', 'note'] as const
export type DiaryKind = (typeof DIARY_KINDS)[number]

export interface DiaryFile {
  path?: string
  url: string
  mime: string
  name: string
}

export interface DiaryEntry {
  id: string
  project_id: string
  entry_date: string
  kind: DiaryKind
  text: string | null
  files: DiaryFile[]
  budget_line_id: string | null
  source: 'panel' | 'whatsapp' | 'app'
  author_name: string | null
  created_at: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/** Pola wpisu z formularza; null, gdy brak i opisu, i plików. */
export function cleanDiaryInput(body: Record<string, unknown>, today: string, filesCount = 0) {
  const text = typeof body.text === 'string' && body.text.trim() ? body.text.trim().slice(0, 4000) : null
  if (!text && !filesCount) return null
  const kind: DiaryKind = (DIARY_KINDS as readonly string[]).includes(String(body.kind))
    ? (body.kind as DiaryKind)
    : filesCount
      ? 'progress'
      : 'note'
  const date = isDate(body.entry_date) && body.entry_date <= today ? body.entry_date : today
  const line = typeof body.budget_line_id === 'string' && UUID.test(body.budget_line_id) ? body.budget_line_id : null
  return { text, kind, entry_date: date, budget_line_id: line }
}

/** Czy podpis zdjęcia / tekst kieruje wpis do dziennika budowy (tekst po normalizeText). */
export function isDiaryText(normalized: string): boolean {
  return CONSTR_WA.diaryWords.test(normalized)
}

/** Rodzaj wpisu z treści: problem, dostawa, odbiór; inaczej postęp prac (ze zdjęciem) albo notatka. */
export function diaryKindFromText(normalized: string, hasFiles: boolean): DiaryKind {
  if (CONSTR_WA.problemWords.test(normalized)) return 'problem'
  if (CONSTR_WA.deliveryWords.test(normalized)) return 'delivery'
  if (CONSTR_WA.inspectionWords.test(normalized)) return 'inspection'
  return hasFiles ? 'progress' : 'note'
}

/** Czy wiadomość jest pytaniem o budżet projektu. */
export function isBudgetQuestion(normalized: string): boolean {
  return CONSTR_WA.budgetQuestion.test(normalized)
}

// ─── Szukanie pozycji budżetu w pytaniu ───────────────────────────────────────

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)

/**
 * Pozycja budżetu, o którą pyta osoba („ile zostało na elektrykę” → „Instalacja elektryczna”).
 * Słowa porównujemy po początku (odmiana): wygrywa pozycja z największą liczbą trafień; remis = brak wyniku.
 * projectWords = słowa nazwy projektu (pomijane, żeby nazwa projektu nie trafiała w pozycję).
 */
export function findBudgetLine<T extends { id: string; name: string }>(
  text: string,
  lines: T[],
  projectWords: string[] = [],
): T | null {
  const skip = new Set([...CONSTR_WA.stopWords, ...projectWords.flatMap(plain)])
  const words = plain(text).filter(w => w.length >= 3 && !skip.has(w))
  if (!words.length) return null
  let best: { l: T; score: number } | null = null
  let tie = false
  for (const l of lines) {
    const keys = plain(l.name).filter(w => w.length >= 3)
    let score = 0
    for (const k of keys) {
      const stem = k.slice(0, Math.max(4, Math.min(k.length - 1, 6)))
      if (
        words.some(
          w =>
            w === k ||
            (stem.length >= 4 && w.startsWith(stem)) ||
            (w.length >= 5 && k.startsWith(w.slice(0, Math.min(w.length - 1, 6)))),
        )
      )
        score++
    }
    if (!score) continue
    if (!best || score > best.score) {
      best = { l, score }
      tie = false
    } else if (score === best.score) tie = true
  }
  return best && !tie ? best.l : null
}

// ─── Gotówka, opłacalność, ostrzeżenia ────────────────────────────────────────

export interface ProjectMoney {
  /** Plan kosztów (suma pozycji budżetu), netto */
  plannedCost: number
  /** Wykonane koszty, netto */
  actualCost: number
  /** Prognoza kosztów na koniec, netto */
  forecastCost: number
  /** Planowana sprzedaż netto (null = nie ustawiona) */
  revenuePlan: number | null
  /** Zafakturowana sprzedaż netto */
  revenueActual: number
  /** Wpłaty od klientów (brutto) */
  received: number
  /** Należności do otrzymania z wystawionych faktur (brutto) */
  receivable: number
  /** Zapłacone koszty (brutto: faktury zapłacone + wydatki + rachunki z dziennika) */
  costsPaid: number
  /** Koszty do zapłaty (brutto) */
  costsUnpaid: number
}

/** Gotówka projektu (szacunek): ile dziś „dołożono” i czy wpływy wystarczą do końca. */
export function projectCash(m: ProjectMoney) {
  const now = r2(m.received - m.costsPaid)
  const costsToCome = r2(Math.max(0, m.forecastCost - m.actualCost))
  const revenueToCome = r2(Math.max(0, (m.revenuePlan ?? 0) - m.revenueActual))
  const end = r2(now + m.receivable + revenueToCome - m.costsUnpaid - costsToCome)
  return { now, costsToCome, revenueToCome, end }
}

/** Zysk, marża i ROI; months = czas trwania (do ROI w skali roku). */
export function profitability(revenue: number | null, cost: number, financing = 0, months: number | null = null) {
  if (revenue == null)
    return { revenue: null, cost: r2(cost + financing), profit: null, margin: null, roi: null, roiYear: null }
  const c = r2(cost + financing)
  const profit = r2(revenue - c)
  const roi = c > 0 ? r2((profit / c) * 100) : null
  const roiYear = roi != null && months && months > 0 ? r2((Math.pow(1 + roi / 100, 12 / months) - 1) * 100) : null
  return {
    revenue: r2(revenue),
    cost: c,
    profit,
    margin: revenue > 0 ? r2((profit / revenue) * 100) : null,
    roi,
    roiYear: roiYear != null && Number.isFinite(roiYear) ? roiYear : null,
  }
}

/** Liczba miesięcy między datami (zaokrąglona w górę, min. 1); null bez dat. */
export function monthsBetween(from: string | null | undefined, to: string | null | undefined): number | null {
  if (!isDate(from) || !isDate(to) || to < from) return null
  const days = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000
  return Math.max(1, Math.ceil(days / 30.44))
}

export interface AlertItem {
  code: AlertCode
  level: 'warn' | 'danger'
  text: string
  /** Klucz do porównania z poprzednim stanem (nowe ostrzeżenie = powiadomienie) */
  key: string
}

/** Ostrzeżenia projektu: prognoza ponad budżet, przekroczone pozycje, opóźnienia, strata, brak gotówki. */
export function projectAlerts(
  m: ProjectMoney,
  rows: Pick<BudgetRow, 'name' | 'over' | 'timing' | 'planned_amount'>[],
  project: { end_date?: string | null; status?: string | null },
  today: string,
): AlertItem[] {
  const out: AlertItem[] = []
  if (m.plannedCost > 0 && m.forecastCost > m.plannedCost * 1.03 + 0.5) {
    const diff = r2(m.forecastCost - m.plannedCost)
    const pct = Math.round((diff / m.plannedCost) * 100)
    out.push({
      code: 'over_forecast',
      level: pct >= 10 ? 'danger' : 'warn',
      text: ALERT_T.over_forecast(fmtMoney(diff), pct),
      key: `over_forecast:${pct >= 10 ? 10 : 3}`,
    })
  }
  const over = rows.filter(r => r.over && r.planned_amount > 0).map(r => r.name)
  if (over.length)
    out.push({
      code: 'line_over',
      level: 'warn',
      text: ALERT_T.line_over(list(over)),
      key: `line_over:${over.sort().join('|')}`,
    })
  const late = rows.filter(r => r.timing === 'late').map(r => r.name)
  if (late.length)
    out.push({ code: 'late', level: 'warn', text: ALERT_T.late(list(late)), key: `late:${late.sort().join('|')}` })
  if (
    project.status === 'active' &&
    project.end_date &&
    project.end_date < today &&
    rows.some(r => r.timing !== 'done' && r.timing !== 'none')
  ) {
    out.push({
      code: 'project_late',
      level: 'danger',
      text: ALERT_T.project_late(fmtDate(project.end_date)),
      key: `project_late:${project.end_date}`,
    })
  }
  if (m.revenuePlan != null && m.revenuePlan > 0 && m.forecastCost > m.revenuePlan + 0.5) {
    out.push({
      code: 'loss',
      level: 'danger',
      text: ALERT_T.loss(fmtMoney(m.forecastCost - m.revenuePlan)),
      key: 'loss',
    })
  }
  const cash = projectCash(m)
  if (m.revenuePlan != null && cash.end < -0.5) {
    out.push({ code: 'cash_gap', level: 'danger', text: ALERT_T.cash_gap(fmtMoney(-cash.end)), key: 'cash_gap' })
  } else if (cash.now < -0.5 && m.costsPaid > 0) {
    out.push({
      code: 'financing_now',
      level: 'warn',
      text: ALERT_T.financing_now(fmtMoney(-cash.now)),
      key: 'financing_now',
    })
  }
  return out
}

const list = (names: string[]) =>
  names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ')

/** Ostrzeżenia, których nie było w poprzednim stanie (do powiadomienia). „Gotówka dziś” nie powiadamia. */
export function newAlerts(prevKeys: string[] | null | undefined, now: AlertItem[]): AlertItem[] {
  const prev = new Set(prevKeys ?? [])
  return now.filter(a => a.code !== 'financing_now' && !prev.has(a.key))
}

// ─── Cashflow plan vs rzeczywistość ───────────────────────────────────────────

export interface CashflowPoint {
  month: string
  planIn: number
  planOut: number
  actualIn: number | null
  actualOut: number | null
  plan: number
  actual: number | null
}

const monthOf = (d: string) => d.slice(0, 7)
function monthsRange(from: string, to: string): string[] {
  const out: string[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  const end = to.slice(0, 7)
  for (let i = 0; i < 240; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`
    out.push(k)
    if (k >= end) break
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/**
 * Cashflow projektu miesiąc po miesiącu (netto, narastająco = wpływy − koszty).
 * Plan: sprzedaż równo na miesiące projektu, koszty pozycji równo na miesiące ich etapu (bez terminu – cały projekt).
 * Rzeczywistość: faktury sprzedaży i koszty wg dat dokumentów, do bieżącego miesiąca.
 */
export function cashflowSeries(
  rows: Pick<BudgetRow, 'planned_amount' | 'start_date' | 'end_date'>[],
  costs: { net: number; date?: string | null }[],
  revenues: { net: number; date?: string | null }[],
  revenuePlan: number | null,
  project: { start_date?: string | null; end_date?: string | null },
  today: string,
): CashflowPoint[] {
  const dates = [
    project.start_date,
    project.end_date,
    ...rows.flatMap(r => [r.start_date, r.end_date]),
    ...costs.map(c => c.date),
    ...revenues.map(r => r.date),
  ].filter(isDate)
  if (!dates.length) return []
  dates.sort()
  const from =
    project.start_date && isDate(project.start_date)
      ? project.start_date < dates[0]
        ? project.start_date
        : dates[0]
      : dates[0]
  const to = dates[dates.length - 1]
  const months = monthsRange(from, to)
  const pStart = monthOf(isDate(project.start_date) ? project.start_date : from)
  const pEnd = monthOf(isDate(project.end_date) ? project.end_date : to)
  const spread = (amount: number, a: string, b: string, into: Map<string, number>) => {
    const ms = months.filter(m => m >= a && m <= b)
    const use = ms.length ? ms : [a <= months[0] ? months[0] : months[months.length - 1]]
    for (const m of use) into.set(m, (into.get(m) ?? 0) + amount / use.length)
  }
  const planIn = new Map<string, number>()
  const planOut = new Map<string, number>()
  if (revenuePlan && revenuePlan > 0) spread(revenuePlan, pStart, pEnd, planIn)
  for (const r of rows) {
    const a = monthOf(r.start_date ?? r.end_date ?? `${pStart}-01`)
    const b = monthOf(r.end_date ?? r.start_date ?? `${pEnd}-01`)
    spread(Number(r.planned_amount) || 0, a <= b ? a : b, a <= b ? b : a, planOut)
  }
  const actIn = new Map<string, number>()
  const actOut = new Map<string, number>()
  const nowM = monthOf(today)
  for (const c of costs) {
    const m = monthOf(isDate(c.date) ? c.date : today)
    actOut.set(m, (actOut.get(m) ?? 0) + c.net)
  }
  for (const r of revenues) {
    const m = monthOf(isDate(r.date) ? r.date : today)
    actIn.set(m, (actIn.get(m) ?? 0) + r.net)
  }
  let plan = 0
  let actual = 0
  return months.map(m => {
    const pi = planIn.get(m) ?? 0
    const po = planOut.get(m) ?? 0
    plan += pi - po
    const past = m <= nowM
    const ai = actIn.get(m) ?? 0
    const ao = actOut.get(m) ?? 0
    if (past) actual += ai - ao
    return {
      month: m,
      planIn: r2(pi),
      planOut: r2(po),
      actualIn: past ? r2(ai) : null,
      actualOut: past ? r2(ao) : null,
      plan: r2(plan),
      actual: past ? r2(actual) : null,
    }
  })
}

// ─── Zestawienie CSV ──────────────────────────────────────────────────────────

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', ',') : String(v)
  // ochrona przed formułami w arkuszu (=, +, -, @, tabulator, CR na początku tekstu) – wspólna reguła z csv-safe
  const safe = typeof v === 'string' ? noFormula(s) : s
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** CSV (średnik, UTF-8 z BOM – otwiera się w Excelu). */
export function toCsv(rows: unknown[][]): string {
  return '﻿' + rows.map(r => r.map(csvCell).join(';')).join('\r\n') + '\r\n'
}
