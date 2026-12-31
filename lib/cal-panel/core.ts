/**
 * Panel kalendarza (po prawej stronie panelu): siatka miesiąca + zadania tygodnia.
 * Czyste funkcje bez importów serwerowych, wspólne dla PL, SK i UA (teksty w texts.ts).
 */

export type CalSection = 'absences' | 'month' | 'week'
export type CalSource = 'google' | 'taxes' | 'payments' | 'reminders'
export type CalSide = 'right' | 'left' | 'hidden'
export type CalWidth = 'narrow' | 'normal' | 'wide'
/**
 * „overlay” – na wierzchu strony (półprzezroczysty, układ się nie przesuwa; bez pinezki chowa się po kliknięciu w stronę);
 * „dock” – zagnieżdżony obok strony: pełne tło, strona zwęża się i robi mu miejsce.
 */
export type CalMode = 'dock' | 'overlay'

export interface CalLayout {
  side: CalSide
  width: CalWidth
  /** Obok strony albo na wierzchu (nad treścią). */
  mode: CalMode
  /** Krycie tła panelu na wierzchu, w procentach (OPACITY_MIN–OPACITY_MAX). */
  opacity: number
  /** Wersja zapisu układu (LAYOUT_VERSION); starszy zapis z dawnym domyślnym kryciem 90% dostaje nowe domyślne. */
  v: number
  /** Na wierzchu: przypięty pinezką (zostaje otwarty) albo podgląd (chowa się po kliknięciu w stronę). */
  pinned: boolean
  /** Kolejność sekcji od góry. */
  order: CalSection[]
  /** Sekcje schowane przez osobę. */
  hidden: CalSection[]
  /** Co pokazywać w siatce i na liście zadań. */
  sources: Record<CalSource, boolean>
  /** Zwinięty do wąskiego paska (bez zmiany strony). */
  collapsed: boolean
  /** Pokazywać zrobione zadania (przekreślone). */
  showDone: boolean
}

export const CAL_SECTIONS: CalSection[] = ['absences', 'month', 'week']
export const CAL_SOURCES: CalSource[] = ['google', 'taxes', 'payments', 'reminders']

/** 2 (28.12.2026): domyślne krycie 95% zamiast 90%. */
export const LAYOUT_VERSION = 2
const OLD_DEFAULT_OPACITY = 90

/** Nowa osoba: panel zwinięty do wąskiego paska obok strony, a otwarty zwęża stronę zamiast ją zasłaniać. */
export const DEFAULT_LAYOUT: CalLayout = {
  side: 'right',
  width: 'normal',
  mode: 'dock',
  opacity: 95,
  v: LAYOUT_VERSION,
  pinned: false,
  order: ['absences', 'month', 'week'],
  hidden: [],
  sources: { google: true, taxes: true, payments: true, reminders: true },
  collapsed: true,
  showDone: true,
}

/** Zdarzenie okna: coś dopisano do kalendarza (np. MiSKa w czacie) – panel wczytuje się od nowa. */
export const CALENDAR_CHANGED = 'misk:calendar-changed'

export const OPACITY_MIN = 40
export const OPACITY_MAX = 100

export const WIDTH_PX: Record<CalWidth, number> = { narrow: 280, normal: 336, wide: 400 }

const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T =>
  typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : def

/** Układ z bazy/localStorage → zawsze poprawny układ (brakujące pola z domyślnego). */
export function normalizeLayout(raw: unknown): CalLayout {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const order = Array.isArray(r.order)
    ? (r.order.filter((s, i, a) => CAL_SECTIONS.includes(s as CalSection) && a.indexOf(s) === i) as CalSection[])
    : []
  // nowa sekcja „Planowane nieobecności” (14.12) – u osób z zapisanym układem trafia na górę
  for (const s of DEFAULT_LAYOUT.order) if (!order.includes(s)) s === 'absences' ? order.unshift(s) : order.push(s)
  const hidden = Array.isArray(r.hidden)
    ? (r.hidden.filter((s, i, a) => CAL_SECTIONS.includes(s as CalSection) && a.indexOf(s) === i) as CalSection[])
    : []
  const src = (r.sources && typeof r.sources === 'object' ? r.sources : {}) as Record<string, unknown>
  const sources = Object.fromEntries(
    CAL_SOURCES.map(s => [s, typeof src[s] === 'boolean' ? (src[s] as boolean) : DEFAULT_LAYOUT.sources[s]]),
  ) as Record<CalSource, boolean>
  // układ zapisuje się w całości, więc 90% sprzed zmiany to dawne domyślne, a nie wybór osoby
  const oldDefault = r.opacity === OLD_DEFAULT_OPACITY && !(typeof r.v === 'number' && r.v >= LAYOUT_VERSION)
  return {
    side: oneOf(r.side, ['right', 'left', 'hidden'] as const, DEFAULT_LAYOUT.side),
    width: oneOf(r.width, ['narrow', 'normal', 'wide'] as const, DEFAULT_LAYOUT.width),
    mode: oneOf(r.mode, ['dock', 'overlay'] as const, DEFAULT_LAYOUT.mode),
    opacity:
      typeof r.opacity === 'number' && Number.isFinite(r.opacity) && !oldDefault
        ? Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, Math.round(r.opacity)))
        : DEFAULT_LAYOUT.opacity,
    v: LAYOUT_VERSION,
    pinned: r.pinned === true,
    order,
    hidden: hidden.length >= CAL_SECTIONS.length ? [] : hidden,
    sources,
    collapsed: typeof r.collapsed === 'boolean' ? r.collapsed : DEFAULT_LAYOUT.collapsed,
    showDone: r.showDone !== false,
  }
}

/** Przesuwa sekcję w górę (-1) albo w dół (+1). */
export function moveSection(l: CalLayout, s: CalSection, dir: -1 | 1): CalLayout {
  const order = [...l.order]
  const i = order.indexOf(s)
  const j = i + dir
  if (i < 0 || j < 0 || j >= order.length) return l
  ;[order[i], order[j]] = [order[j], order[i]]
  return { ...l, order }
}

// ───────────── daty (RRRR-MM-DD, bez stref – dzień kalendarzowy) ─────────────

export const isIsoDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const fromUtc = (d: Date) => d.toISOString().slice(0, 10)

export function addDays(iso: string, n: number): string {
  const d = toUtc(iso)
  d.setUTCDate(d.getUTCDate() + n)
  return fromUtc(d)
}

/** Poniedziałek tygodnia, w którym jest dzień. */
export function weekStart(iso: string): string {
  const dow = (toUtc(iso).getUTCDay() + 6) % 7 // pon = 0
  return addDays(iso, -dow)
}

export function addMonths(iso: string, n: number): string {
  const d = toUtc(`${iso.slice(0, 7)}-01`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return fromUtc(d)
}

/** 6 tygodni (42 dni) od poniedziałku przed 1. dniem miesiąca – zawsze ta sama wysokość siatki. */
export function monthGrid(monthIso: string): string[] {
  const first = weekStart(`${monthIso.slice(0, 7)}-01`)
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

/** Dzisiejsza data w strefie wersji kraju. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

// ───────────── zadania ─────────────

export type CalItemKind = 'google' | 'tax' | 'pay_in' | 'pay_out' | 'reminder'

export interface CalItem {
  /** Stały klucz (do „zrobione”). */
  key: string
  date: string
  time?: string | null
  title: string
  sub?: string | null
  kind: CalItemKind
  href?: string | null
  /** Link poza MiSK (Google). */
  external?: boolean
  done: boolean
  /** Własne zadanie osoby (miska_reminders.id) – można je zmienić i usunąć w panelu. */
  id?: string | null
  /** Wydarzenie na kilka dni: pierwszy i ostatni dzień (ta sama pozycja pokazuje się w każdym dniu). */
  start?: string | null
  end?: string | null
  /** Bez godziny (cały dzień). */
  allDay?: boolean
}

/**
 * Dni wydarzenia od `start` do `end` (włącznie), przycięte do okna `from`–`to`.
 * Bez `end` albo z `end` przed `start` – sam pierwszy dzień. Najwyżej 366 dni.
 */
export function spanDates(start: string, end: string | null | undefined, from: string, to: string): string[] {
  const last = end && isIsoDate(end) && end > start ? end : start
  const out: string[] = []
  let d = start < from ? from : start
  const stop = last > to ? to : last
  while (d <= stop && out.length < 366) {
    out.push(d)
    d = addDays(d, 1)
  }
  return out
}

/** Liczba dni wydarzenia (1 = jeden dzień). */
export function spanLength(start: string, end: string | null | undefined): number {
  if (!end || !isIsoDate(end) || end <= start) return 1
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000) + 1
}

export const SOURCE_OF: Record<CalItemKind, CalSource> = {
  google: 'google',
  tax: 'taxes',
  pay_in: 'payments',
  pay_out: 'payments',
  reminder: 'reminders',
}

/** Zadania z włączonych źródeł, posortowane: dzień, potem bez godziny, potem godzina. */
export function visibleItems(items: CalItem[], l: CalLayout): CalItem[] {
  return items
    .filter(i => l.sources[SOURCE_OF[i.kind]] && (l.showDone || !i.done))
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.time ? 1 : 0) - (b.time ? 1 : 0) ||
        (a.time ?? '').localeCompare(b.time ?? '') ||
        a.title.localeCompare(b.title),
    )
}

/** Liczba niezrobionych rzeczy w każdym dniu (kropki w siatce). */
export function countByDay(items: CalItem[]): Map<string, { open: number; kinds: Set<CalItemKind> }> {
  const m = new Map<string, { open: number; kinds: Set<CalItemKind> }>()
  for (const i of items) {
    const e = m.get(i.date) ?? { open: 0, kinds: new Set<CalItemKind>() }
    if (!i.done) e.open++
    e.kinds.add(i.kind)
    m.set(i.date, e)
  }
  return m
}

/** Klucz zrobionego zadania: tylko bezpieczne znaki, najwyżej 200. */
export function cleanKey(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const k = v.trim()
  return k && k.length <= 200 && /^[\w:./|@-]+$/.test(k) ? k : null
}
