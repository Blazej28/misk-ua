/**
 * Planowane nieobecności („nie ma mnie od 21.12 do 04.01”) – informacja dla zespołu, niezależna od urlopów w Kadrach.
 * Czyste funkcje bez importów serwerowych, wspólne dla PL, SK i UA (słowa kraju w lib/absences/texts.ts).
 */

export type AbsenceSource = 'form' | 'miska' | 'whatsapp'

export interface PlannedAbsence {
  id: string
  userId: string | null
  personName: string
  from: string
  to: string
  note: string | null
  source: AbsenceSource
  createdBy: string | null
  /** Czy osoba z sesji może usunąć wpis (dodała go, dotyczy jej, właściciel/administrator, Kadry). */
  canDelete?: boolean
}

export const MAX_ABSENCE_DAYS = 366

const ISO = /^\d{4}-\d{2}-\d{2}$/
export const isIso = (v: unknown): v is string => typeof v === 'string' && ISO.test(v) && validIso(v)

function validIso(iso: string): boolean {
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso
}

export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

/** Wpis zachodzi na okres [from, to] (włącznie). */
export const overlaps = (a: { from: string; to: string }, from: string, to: string) => a.from <= to && a.to >= from

/** „21.12–04.01”, jeden dzień „23.12”; z rokiem, gdy okres przechodzi przez rok albo withYear. */
export function rangeLabel(from: string, to: string, withYear = false): string {
  const y = withYear || from.slice(0, 4) !== to.slice(0, 4)
  const f = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}${y ? `.${iso.slice(0, 4)}` : ''}`
  return from === to ? f(from) : `${f(from)}–${f(to)}`
}

/** Dni (RRRR-MM-DD) z okresu [from, to], w których ktoś jest nieobecny → imiona. */
export function absenceDays(list: PlannedAbsence[], from: string, to: string): Map<string, string[]> {
  const m = new Map<string, string[]>()
  for (const a of list) {
    let d = a.from < from ? from : a.from
    const end = a.to > to ? to : a.to
    for (let i = 0; d <= end && i < 400; i++, d = addDaysIso(d, 1)) {
      const names = m.get(d) ?? []
      if (!names.includes(a.personName)) names.push(a.personName)
      m.set(d, names)
    }
  }
  return m
}

/** Sprawdza dane z formularza / MiSKI. Zwraca kod błędu albo poprawne wartości. */
export function cleanAbsenceInput(r: {
  personName?: unknown
  from?: unknown
  to?: unknown
  note?: unknown
}):
  | { ok: true; personName: string; from: string; to: string; note: string | null }
  | { ok: false; error: 'name' | 'dates' | 'order' | 'long' } {
  const personName = typeof r.personName === 'string' ? r.personName.replace(/\s+/g, ' ').trim().slice(0, 120) : ''
  if (!personName) return { ok: false, error: 'name' }
  const from = isIso(r.from) ? r.from : null
  const to = isIso(r.to) ? r.to : from
  if (!from || !to) return { ok: false, error: 'dates' }
  if (to < from) return { ok: false, error: 'order' }
  if (daysBetween(from, to) > MAX_ABSENCE_DAYS) return { ok: false, error: 'long' }
  const note = typeof r.note === 'string' && r.note.trim() ? r.note.trim().slice(0, 500) : null
  return { ok: true, personName, from, to, note }
}

// ───────────── rozpoznawanie z tekstu („nie ma mnie od 21 grudnia do 04 stycznia”) ─────────────

/** Jak normalizeText z WhatsAppa: małe litery, bez znaków diakrytycznych, ł → l, pojedyncze spacje. */
export function normAbsence(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/\s+/g, ' ').trim()
}

export interface AbsenceWords {
  /** Zwroty w 1. osobie, po których wiadomość to planowana nieobecność (np. „nie ma mnie”). */
  keywords: readonly string[]
  /** Początki nazw miesięcy (styczeń…grudzień), po kolei 12 pozycji. */
  months: readonly (readonly string[])[]
  /** Słowa łączące zakres („do”, „-”). */
  rangeWords: readonly string[]
}

export function hasAbsenceIntent(text: string, w: AbsenceWords): boolean {
  const n = ` ${normAbsence(text)} `
  return w.keywords.some(k => n.includes(normAbsence(k)))
}

interface Tok {
  day: number
  month: number | null
  year: number | null
  start: number
  end: number
}

function monthOf(word: string, w: AbsenceWords): number | null {
  const n = normAbsence(word)
  if (n.length < 3) return null
  for (let i = 0; i < 12; i++) if (w.months[i].some(stem => n.startsWith(normAbsence(stem)))) return i + 1
  return null
}

function resolve(day: number, month: number, year: number | null, base: string): string | null {
  const y0 = year ?? Number(base.slice(0, 4))
  const fmt = (y: number) => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  let iso = fmt(y0 < 100 ? 2000 + y0 : y0)
  if (!validIso(iso)) return null
  // bez roku: data sprzed ponad 60 dni to zapewne przyszły rok („od 21.12 do 04.01” pisane w grudniu)
  if (year === null && iso < addDaysIso(base, -60)) {
    iso = fmt(y0 + 1)
    if (!validIso(iso)) return null
  }
  return iso
}

/**
 * Daty od–do z tekstu: „od 21 grudnia do 04 stycznia”, „21.12–4.01”, „od 21 do 28 grudnia”, „23.12.2026”.
 * Jedna data = jeden dzień. `today` = dzisiejsza data w strefie kraju.
 */
export function parseAbsenceDates(text: string, today: string, w: AbsenceWords): { from: string; to: string } | null {
  const n = normAbsence(text)
  const re = /(\d{1,2})(?:[./](\d{1,2})(?:[./](\d{2,4}))?|\s*\.?\s*([^\s\d.,;:!?()\-–—/]+)(?:\s+(\d{4}))?)?/gu
  const toks: Tok[] = []
  for (const m of n.matchAll(re)) {
    const start = m.index ?? 0
    // liczba w środku innej liczby (np. kwota) – pomijamy
    if (start > 0 && /\d/.test(n[start - 1])) continue
    const day = Number(m[1])
    if (day < 1 || day > 31) continue
    if (m[2]) {
      const month = Number(m[2])
      if (month < 1 || month > 12) continue
      toks.push({ day, month, year: m[3] ? Number(m[3]) : null, start, end: start + m[0].length })
    } else if (m[4] && monthOf(m[4], w)) {
      toks.push({ day, month: monthOf(m[4], w), year: m[5] ? Number(m[5]) : null, start, end: start + m[0].length })
    } else {
      // sam dzień – liczy się tylko przed pełną datą („od 21 do 28 grudnia”)
      toks.push({ day, month: null, year: null, start, end: start + String(m[1]).length })
    }
  }
  const dates: string[] = []
  for (let i = 0; i < toks.length && dates.length < 2; i++) {
    const t = toks[i]
    if (t.month) {
      const prev = dates[0]
      let iso = resolve(t.day, t.month, t.year, prev ?? today)
      if (!iso) continue
      if (prev && iso < prev && t.year === null) iso = resolve(t.day, t.month, Number(iso.slice(0, 4)) + 1, prev)
      if (iso) dates.push(iso)
      continue
    }
    const next = toks[i + 1]
    if (!next?.month || dates.length) continue
    const between = normAbsence(n.slice(t.end, next.start))
    const connector = between === '' || w.rangeWords.some(r => between === normAbsence(r)) || /^[-–—]$/.test(between)
    if (!connector) continue
    let month = next.month
    let year = next.year
    // „od 28 do 3 stycznia” – początek w poprzednim miesiącu
    if (t.day > next.day) {
      month = month === 1 ? 12 : month - 1
      if (next.month === 1 && year !== null) year -= 1
    }
    const iso = resolve(t.day, month, year, today)
    if (iso) dates.push(iso)
  }
  if (!dates.length) return null
  const from = dates[0]
  const to = dates[1] && dates[1] >= from ? dates[1] : from
  if (daysBetween(from, to) > MAX_ABSENCE_DAYS) return null
  return { from, to }
}
