/**
 * Kontynuacja numeracji faktur sprzedaży pobranych z KSeF.
 *
 * - detectNumbering: z numerów faktur sprzedaży (np. FMPP/96/10/2026) odgaduje wzór
 *   ({NR}, {MM}, {RRRR}…), sposób zerowania i ostatni numer.
 * - usedSeqFloor: najwyższy numer kolejny już zajęty w danym okresie (KSeF + aplikacja),
 *   żeby nowa faktura w aplikacji dostała kolejny wolny numer.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAll, allRows } from '@/lib/supabase/fetch-all'
import { formatInvoiceNumber, latestInSequence, numberPeriod, type NumberReset } from './numbering'

export interface DetectedNumbering {
  pattern: string
  reset: NumberReset
  last_number: number
  last_full_number: string
  last_issue_date: string
  sample_size: number
}

interface Row {
  invoice_number: string | null
  issue_date: string | null
}

const SEP = /([\/\-_.\s]+)/

/** Zamienia jeden numer na wzór; null, gdy nie da się jednoznacznie wskazać numeru kolejnego. */
function templateOf(num: string, issueDate: string): { pattern: string; seq: number } | null {
  const [y, m] = issueDate.slice(0, 10).split('-')
  const parts = num.trim().split(SEP)
  let monthUsed = false
  let yearUsed = false
  const candidates: number[] = []
  const out = parts.map((p, i) => {
    if (i % 2 === 1) return p // separator
    if (!yearUsed && p === y) {
      yearUsed = true
      return '{RRRR}'
    }
    if (/^\d+$/.test(p)) candidates.push(i)
    return p
  })
  // Miesiąc: dwucyfrowy token równy miesiącowi z daty wystawienia (gdy jest więcej kandydatów)
  if (candidates.length > 1) {
    const mi = candidates.find(i => parts[i] === m)
    if (mi !== undefined) {
      out[mi] = '{MM}'
      monthUsed = true
      candidates.splice(candidates.indexOf(mi), 1)
    }
  }
  // Rok dwucyfrowy (np. …/26), gdy zostało więcej kandydatów
  if (!yearUsed && candidates.length > 1) {
    const yi = candidates.find(i => parts[i] === y.slice(2))
    if (yi !== undefined) {
      out[yi] = '{RR}'
      yearUsed = true
      candidates.splice(candidates.indexOf(yi), 1)
    }
  }
  if (candidates.length !== 1) return null
  const ci = candidates[0]
  const tok = parts[ci]
  out[ci] = tok.length > 1 && tok.startsWith('0') ? `{NR${Math.min(tok.length, 9)}}` : '{NR}'
  void monthUsed
  return { pattern: out.join(''), seq: Number(tok) }
}

type Parsed = { pattern: string; seq: number; number: string; date: string }

function parseRows(rows: Row[]): Parsed[] {
  return rows
    .filter(r => r.invoice_number && r.issue_date)
    .map(r => ({
      ...templateOf(r.invoice_number!, r.issue_date!),
      number: r.invoice_number!,
      date: r.issue_date!.slice(0, 10),
    }))
    .filter((r): r is Parsed => !!r.pattern)
}

/** Wzór numeracji, do którego należy numer (np. „FMPP/96/10/2026” → „FMPP/{NR}/{MM}/{RRRR}”). */
export function patternOfNumber(num: string, issueDate: string): string | null {
  return templateOf(num, issueDate)?.pattern ?? null
}

/** Wzór i numer kolejny z pełnego numeru (np. „OBE/25/08/2026” → OBE/{NR2}/{MM}/{RRRR}, 25). */
export function parseInvoiceNumber(num: string, issueDate: string): { pattern: string; seq: number } | null {
  return templateOf(num, issueDate)
}

// Sposób zerowania: numer 1–3 na początku miesiąca → co miesiąc; ciągłość między miesiącami lub
// wysokie numery w jednym miesiącu → co rok; bez roku we wzorze → ciągła.
function resetFor(pattern: string, same: Parsed[]): NumberReset {
  const hasYear = /\{RR(RR)?\}/.test(pattern)
  const hasMonth = /\{MM\}/.test(pattern)
  let reset: NumberReset = hasYear ? 'yearly' : 'never'
  if (hasMonth && hasYear) {
    const byMonth = new Map<string, number[]>()
    for (const p of same) {
      const k = p.date.slice(0, 7)
      byMonth.set(k, [...(byMonth.get(k) ?? []), p.seq])
    }
    const months = [...byMonth.keys()].sort()
    const mins = months.map(k => Math.min(...byMonth.get(k)!))
    const maxs = months.map(k => Math.max(...byMonth.get(k)!))
    const restarts = months.some((_, i) => i > 0 && mins[i] <= maxs[i - 1])
    const continues = months.length > 1 && months.every((_, i) => i === 0 || mins[i] > maxs[i - 1])
    if (restarts) reset = 'monthly'
    else if (!continues && mins.every(v => v <= 3)) reset = 'monthly'
  }
  return reset
}

function summarize(pattern: string, same: Parsed[]): DetectedNumbering {
  const last = [...same].sort((a, b) => (a.date === b.date ? b.seq - a.seq : b.date.localeCompare(a.date)))[0]
  return {
    pattern,
    reset: resetFor(pattern, same),
    last_number: last.seq,
    last_full_number: last.number,
    last_issue_date: last.date,
    sample_size: same.length,
  }
}

/** Zera wiodące nie tworzą osobnej serii: „OBE/02/…” i „OBE/12/…” to ta sama seria. */
export const seriesKeyOf = (pattern: string) => pattern.replace(/\{NR\d?\}/, '{NR}')

export function detectNumbering(rows: Row[]): DetectedNumbering | null {
  const all = detectAllSeries(rows)
  return all[0] ?? null
}

/** Wszystkie serie numeracji z historii (najliczniejsza pierwsza), np. FMPP/…, OBE/…, FKK/…, …/MM/RRRR. */
export function detectAllSeries(rows: Row[]): DetectedNumbering[] {
  const parsed = parseRows(rows)
  if (!parsed.length) return []
  const groups = new Map<string, Parsed[]>()
  for (const p of parsed) groups.set(seriesKeyOf(p.pattern), [...(groups.get(seriesKeyOf(p.pattern)) ?? []), p])
  return [...groups.values()]
    .map(list => {
      // Wzór z najczęstszym zapisem numeru (np. z zerem wiodącym)
      const counts = new Map<string, number>()
      for (const p of list) counts.set(p.pattern, (counts.get(p.pattern) ?? 0) + 1)
      const pattern = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
      return summarize(pattern, list)
    })
    .sort((a, b) => b.sample_size - a.sample_size || b.last_issue_date.localeCompare(a.last_issue_date))
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Wyrażenie wyłapujące numer kolejny z numerów w tym samym okresie co issueDate. */
export function patternRegex(pattern: string, reset: NumberReset, issueDate: string): RegExp {
  const [y, m, d] = issueDate.slice(0, 10).split('-')
  const re = pattern
    .split(/(\{[A-Z]+\d?\})/)
    .map(t => {
      if (/^\{NR\d?\}$/.test(t)) return '(\\d+)'
      if (t === '{RRRR}') return reset === 'never' ? '\\d{4}' : y
      if (t === '{RR}') return reset === 'never' ? '\\d{2}' : y.slice(2)
      if (t === '{MM}') return reset === 'monthly' ? m : '\\d{2}'
      if (t === '{DD}') return '\\d{2}'
      return esc(t)
    })
    .join('')
  void d
  return new RegExp(`^${re}$`)
}

/**
 * Najwyższy zajęty numer kolejny w okresie issueDate: faktury sprzedaży z KSeF,
 * faktury wystawione w aplikacji i licznik. Zwraca 0, gdy nic nie ma.
 *
 * includeCounter=false (wystawianie, po pobraniu numeru z licznika): pomija też faktury, którym numer dał TEN licznik
 * (ta sama seria i okres, numer kolejny zgodny z number_seq) – licznik już je zna. Inaczej dwie faktury wystawiane
 * w tej samej chwili widziały nawzajem swoje numery jako „zajęte z zewnątrz” i przeskakiwały je: przy 15 równoległych
 * „Wystaw” numery 1, 3, 4, 5, 6, 12, 13… zamiast 1–15 (red team 18.12.2026, FIN-R2-01).
 */
type SalesNumberRow = {
  number: string | null
  number_seq?: number | null
  number_series?: string | null
  number_period?: string | null
}

/** Numer nadany przez licznik tej serii i okresu (i nie zmieniony później ręcznie). */
export function fromCounter(r: SalesNumberRow, series: string, period: string, seq: number): boolean {
  return r.number_series === series && r.number_period === period && Number(r.number_seq) === seq
}

export async function usedSeqFloor(
  supabase: SupabaseClient,
  companyId: string,
  pattern: string,
  reset: NumberReset,
  issueDate: string,
  series: string,
  includeCounter = true,
): Promise<number> {
  const re = patternRegex(pattern, reset, issueDate)
  const period = numberPeriod(issueDate, reset)
  const y = issueDate.slice(0, 4)
  // Supabase oddaje najwyżej 1000 wierszy (max-rows): .limit(5000) po cichu ucinał listę, więc w firmie z ponad
  // 1000 faktur „najwyższy zajęty numer” bywał zaniżony i nowa faktura mogła dostać zajęty numer (ST-PERF-009).
  // Strony po id + zawężenie do lat okresu (przy zerowaniu numeracji).
  const from = `${Number(y) - 1}-01-01`
  const to = `${Number(y) + 1}-12-31`
  // Błąd odczytu = jak dawniej brak danych (0); przed duplikatem chroni i tak sprawdzenie numeru przy wystawieniu
  const none = <T>(): T[] => []
  const [k, s, a] = await Promise.all([
    fetchAll<{ invoice_number: string | null }>((f, t) => {
      let q = supabase
        .from('ksef_imported_invoices')
        .select('invoice_number')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
      if (reset !== 'never') q = q.gte('issue_date', from).lte('issue_date', to)
      return q.order('id').range(f, t)
    }).catch(none<{ invoice_number: string | null }>),
    fetchAll<SalesNumberRow>((f, t) => {
      let q = supabase
        .from('sales_invoices')
        .select('number, number_seq, number_series, number_period')
        .eq('company_id', companyId)
        .not('number', 'is', null)
      if (reset !== 'never') q = q.gte('issue_date', from).lte('issue_date', to)
      return q.order('id').range(f, t)
    }).catch(none<SalesNumberRow>),
    // Faktury przeniesione z poprzedniego programu: ich numery też są zajęte
    fetchAll<{ number: string | null }>((f, t) => {
      let q = supabase.from('archived_invoices').select('number').eq('company_id', companyId).eq('kind', 'sale')
      if (reset !== 'never') q = q.gte('issue_date', from).lte('issue_date', to)
      return q.order('id').range(f, t)
    }).catch(none<{ number: string | null }>),
  ])
  let max = 0
  for (const r of k) {
    const mm = r.invoice_number?.trim().match(re)
    if (mm) max = Math.max(max, Number(mm[1]))
  }
  for (const r of s) {
    const mm = r.number?.trim().match(re)
    if (!mm) continue
    const n = Number(mm[1])
    if (!includeCounter && fromCounter(r, series, period, n)) continue
    max = Math.max(max, n)
  }
  for (const r of a) {
    const mm = r.number?.trim().match(re)
    if (mm) max = Math.max(max, Number(mm[1]))
  }
  if (!includeCounter) return max
  const { data: c } = await supabase
    .from('invoice_counters')
    .select('last_number')
    .eq('company_id', companyId)
    .eq('series', series)
    .eq('period', period)
    .maybeSingle()
  return Math.max(max, Number(c?.last_number ?? 0))
}

/**
 * Ostatnia (najpóźniejsza datą wystawienia) faktura w tej samej serii i okresie numeracji co issueDate:
 * wystawione w aplikacji, wysłane do KSeF z innego programu i przeniesione z poprzedniego programu.
 */
export async function lastInSequence(
  supabase: SupabaseClient,
  companyId: string,
  pattern: string,
  reset: NumberReset,
  issueDate: string,
  excludeInvoiceId?: string | null,
): Promise<{ number: string; date: string } | null> {
  const re = patternRegex(pattern, reset, issueDate)
  const y = Number(issueDate.slice(0, 4))
  const from = reset === 'never' ? '1900-01-01' : `${y - 1}-01-01`
  let app = supabase
    .from('sales_invoices')
    .select('id, number, issue_date')
    .eq('company_id', companyId)
    .not('number', 'is', null)
    .neq('status', 'cancelled')
    .gte('issue_date', from)
    .order('issue_date', { ascending: false })
  if (excludeInvoiceId) app = app.neq('id', excludeInvoiceId)
  const [a, k, r] = await Promise.all([
    allRows(app),
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('invoice_number, issue_date')
        .eq('company_id', companyId)
        .eq('subject_type', 'Subject1')
        .gte('issue_date', from)
        .order('issue_date', { ascending: false }),
    ),
    allRows(
      supabase
        .from('archived_invoices')
        .select('number, issue_date')
        .eq('company_id', companyId)
        .eq('kind', 'sale')
        .gte('issue_date', from)
        .order('issue_date', { ascending: false }),
    ),
  ])
  return latestInSequence(
    [
      ...((a.data ?? []) as { number: string | null; issue_date: string | null }[]).map(x => ({
        number: x.number,
        date: x.issue_date,
      })),
      ...((k.data ?? []) as { invoice_number: string | null; issue_date: string | null }[]).map(x => ({
        number: x.invoice_number,
        date: x.issue_date,
      })),
      ...((r.data ?? []) as { number: string | null; issue_date: string | null }[]).map(x => ({
        number: x.number,
        date: x.issue_date,
      })),
    ],
    re,
  )
}

/**
 * Faktury sprzedaży z KSeF do wykrycia wzoru. withArchive („Fakturuję tylko w MiSKa”): także faktury
 * przeniesione z poprzedniego programu, żeby numeracja szła dalej od ostatniej z nich.
 */
export async function detectSeriesFromKsef(
  supabase: SupabaseClient,
  companyId: string,
  withArchive = false,
): Promise<DetectedNumbering[]> {
  const [{ data }, arch] = await Promise.all([
    supabase
      .from('ksef_imported_invoices')
      .select('invoice_number, issue_date')
      .eq('company_id', companyId)
      .eq('subject_type', 'Subject1')
      .order('issue_date', { ascending: false })
      .limit(1000),
    withArchive
      ? supabase
          .from('archived_invoices')
          .select('number, issue_date')
          .eq('company_id', companyId)
          .eq('kind', 'sale')
          .order('issue_date', { ascending: false })
          .limit(1000)
      : Promise.resolve({ data: [] as { number: string; issue_date: string }[] }),
  ])
  const seen = new Set(((data ?? []) as Row[]).map(r => r.invoice_number))
  const fromArchive = ((arch.data ?? []) as { number: string; issue_date: string }[])
    .filter(r => !seen.has(r.number))
    .map(r => ({ invoice_number: r.number, issue_date: r.issue_date }))
  return detectAllSeries([...((data ?? []) as Row[]), ...fromArchive])
}

export async function detectFromKsef(supabase: SupabaseClient, companyId: string): Promise<DetectedNumbering | null> {
  const { data } = await supabase
    .from('ksef_imported_invoices')
    .select('invoice_number, issue_date')
    .eq('company_id', companyId)
    .eq('subject_type', 'Subject1')
    .order('issue_date', { ascending: false })
    .limit(500)
  return detectNumbering((data ?? []) as Row[])
}

/** Podgląd następnego numeru (bez rezerwowania). */
export async function previewNextNumber(
  supabase: SupabaseClient,
  companyId: string,
  pattern: string,
  reset: NumberReset,
  issueDate: string,
  series = 'VAT',
): Promise<string> {
  const floor = await usedSeqFloor(supabase, companyId, pattern, reset, issueDate, series)
  return formatInvoiceNumber(pattern, floor + 1, issueDate)
}
