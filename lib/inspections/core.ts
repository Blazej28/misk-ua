/**
 * Kontrola z urzędu – czyste funkcje bez importów serwerowych, wspólne dla PL, SK i UA.
 * Szablony kontroli, nazwy dokumentów i słowa kraju są w lib/inspections/texts.ts.
 *
 * Kontrola = rodzaj (szablon) + okres od–do. Lista wymaganych dokumentów to pozycje szablonu (i pozycje dopisane
 * z pisma urzędu). Pozycja ze źródłem (np. „Faktury sprzedaży”) zbiera się sama z programu jako linki do istniejących
 * rekordów – nic nie jest kopiowane. Pozycję bez źródła (oświadczenie, dokument spoza programu) uzupełnia się plikiem
 * z Moich dokumentów albo prośbą do klienta.
 */

import { noFormula } from '@/lib/security/csv-safe'
import type { ViewArea } from '@/lib/team'

/** Źródła danych w programie, z których pozycje zbierają się same. */
export const SOURCE_KEYS = [
  'sales',
  'purchases',
  'bank',
  'cash',
  'fiscal',
  'ledger',
  'vat',
  'taxes',
  'contracts',
  'assets',
  'payroll',
  'zus',
  'employment',
  'attendance',
  'hr_docs',
  'foreigners',
] as const
export type SourceKey = (typeof SOURCE_KEYS)[number]

/**
 * Obszar programu, który trzeba widzieć, żeby dostać dane źródła w kontroli (B-04, przegląd 15.12):
 * np. listy płac i umowy tylko z dostępem do Kadr, wyciągi tylko z dostępem do rachunków.
 */
export const SOURCE_AREA: Record<SourceKey, ViewArea> = {
  sales: 'invoices',
  purchases: 'documents',
  bank: 'bank',
  cash: 'bank',
  fiscal: 'documents',
  ledger: 'accounting',
  vat: 'finance',
  taxes: 'finance',
  contracts: 'documents',
  assets: 'accounting',
  payroll: 'hr',
  zus: 'hr',
  employment: 'hr',
  attendance: 'hr',
  hr_docs: 'hr',
  foreigners: 'hr',
}

export interface InspectionItemDef {
  key: string
  label: string
  /** Krótka podpowiedź, co dokładnie przygotować */
  hint?: string
  /** Skąd program sam zbiera dokumenty; brak = trzeba dodać plik albo poprosić klienta */
  sources?: readonly SourceKey[]
  /** Oświadczenie do podpisu (program daje wzór PDF) */
  statement?: boolean
}

export interface InspectionTemplate {
  key: string
  label: string
  /** Urząd (nazwa skrócona do listy) */
  authority: string
  description: string
  /** Słowa z pisma / polecenia, po których rozpoznajemy rodzaj (bez znaków diakrytycznych, małe litery) */
  keywords: readonly string[]
  items: readonly string[]
}

export type ItemStatus = 'ok' | 'missing' | 'requested' | 'na'

/** Stan pozycji zapisany w kontroli (item_state[key]). */
export interface ItemState {
  na?: boolean
  /** Dokumenty z Moich dokumentów dołączone ręcznie */
  docs?: string[]
  note?: string
  requested_at?: string
}

export interface ExtraItem {
  key: string
  label: string
  statement?: boolean
}

export const INSPECTION_STATUSES = ['preparing', 'ready', 'closed'] as const
export type InspectionStatus = (typeof INSPECTION_STATUSES)[number]

export interface LinkedRecord {
  id: string
  label: string
  date: string | null
  href: string
  /** Plik w prywatnym Blob (/api/files/...), gdy jest */
  fileUrl?: string | null
  amount?: number | null
  currency?: string | null
}

export interface SourceResult {
  /** Ile rekordów jest w okresie (lista może być krótsza) */
  count: number
  records: LinkedRecord[]
  /** Ekran z pełną listą */
  listHref: string
}

/** Ile rekordów jednego źródła pokazujemy na ekranie kontroli (paczka ZIP bierze wszystkie). */
export const RECORDS_ON_SCREEN = 40

// ───────────── daty i okres ─────────────

const ISO = /^\d{4}-\d{2}-\d{2}$/
export function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

export function lastDayOfMonth(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month, 0))
  return d.toISOString().slice(0, 10)
}

const pad = (n: number) => String(n).padStart(2, '0')

/** „31.12.2025” */
export const dateLabel = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`

/** „01.01.2025–31.12.2025” */
export function periodLabel(from: string, to: string): string {
  return `${dateLabel(from)}–${dateLabel(to)}`
}

/** Miesiące „RRRR-MM” w okresie (najwyżej 120). */
export function monthsIn(from: string, to: string): string[] {
  const out: string[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  const end = to.slice(0, 7)
  for (let i = 0; i < 120; i++) {
    const k = `${y}-${pad(m)}`
    if (k > end) break
    out.push(k)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** Małe litery bez znaków diakrytycznych (ł → l), pojedyncze spacje. */
export function normText(s: string): string {
  return s.toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim()
}

export interface PeriodWords {
  /** Początki nazw miesięcy (styczeń…grudzień), po kolei 12 pozycji; „maj=” = tylko całe słowo */
  months: readonly (readonly string[])[]
  /** Słowa „rok”, „r.” (po nich / przed nimi sam rok = cały rok) */
  year: readonly string[]
  /** Słowa „kwartał” */
  quarter: readonly string[]
}

function monthOfWord(word: string, w: PeriodWords): number | null {
  const n = normText(word)
  if (n.length < 3) return null
  // „maj=” = całe słowo (żeby „majątek” nie był majem), inne zapisy = początek słowa
  const hit = (stem: string) => (stem.endsWith('=') ? n === normText(stem.slice(0, -1)) : n.startsWith(normText(stem)))
  for (let i = 0; i < 12; i++) if (w.months[i].some(hit)) return i + 1
  return null
}

interface Point {
  /** Początek i koniec tego, co oznacza zapis (dzień, miesiąc albo rok) */
  from: string
  to: string
  pos: number
  /** Brak roku w zapisie – rok uzupełniamy */
  noYear?: boolean
  month?: number
  day?: number
}

/**
 * Okres kontroli z tekstu (polecenie albo pismo): „od 01.01.2025 do 31.12.2025”, „za 2025 rok”, „od stycznia
 * do czerwca 2025”, „03.2025–06.2025”, „marzec 2025”, „II kwartał 2025”. Kontrole dotyczą przeszłości, więc
 * data bez roku to ostatnie takie miesiące przed dzisiaj. Zwraca null, gdy nie ma okresu.
 */
export function parsePeriod(text: string, today: string, w: PeriodWords): { from: string; to: string } | null {
  const n = normText(text)
  const thisYear = Number(today.slice(0, 4))
  const pts: Point[] = []
  // pełne daty dd.mm.rrrr / rrrr-mm-dd
  for (const m of n.matchAll(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/g)) {
    const iso = `${m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`
    if (isIsoDate(iso)) pts.push({ from: iso, to: iso, pos: m.index ?? 0 })
  }
  for (const m of n.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) {
    const iso = `${m[1]}-${m[2]}-${m[3]}`
    if (isIsoDate(iso)) pts.push({ from: iso, to: iso, pos: m.index ?? 0 })
  }
  // dd.mm bez roku
  for (const m of n.matchAll(/(?<![\d./-])(\d{1,2})\.(\d{1,2})(?![\d./-])/g)) {
    const d = Number(m[1])
    const mo = Number(m[2])
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12)
      pts.push({ from: '', to: '', pos: m.index ?? 0, noYear: true, month: mo, day: d })
  }
  // mm.rrrr / mm/rrrr
  for (const m of n.matchAll(/(?<![\d./-])(\d{1,2})[./](\d{4})\b/g)) {
    const mo = Number(m[1])
    if (mo < 1 || mo > 12) continue
    const y = Number(m[2])
    pts.push({ from: `${y}-${pad(mo)}-01`, to: lastDayOfMonth(y, mo), pos: m.index ?? 0 })
  }
  // kwartał: „ii kwartal 2025”, „2 kw. 2025”, „q2 2025”
  const qWords = w.quarter.map(q => normText(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const qRe = new RegExp(`\\b(iv|iii|ii|i|[1-4])\\.?\\s*(?:${qWords})\\.?\\s*(\\d{4})|\\bq([1-4])\\s*(\\d{4})`, 'g')
  for (const m of n.matchAll(qRe)) {
    const roman: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4 }
    const q = m[1] ? (roman[m[1]] ?? Number(m[1])) : Number(m[3])
    const y = Number(m[2] ?? m[4])
    pts.push({ from: `${y}-${pad(q * 3 - 2)}-01`, to: lastDayOfMonth(y, q * 3), pos: m.index ?? 0 })
  }
  // nazwy miesięcy (z rokiem albo bez); „21 marca 2025” = dzień
  for (const m of n.matchAll(/(?:(\d{1,2})\s+)?([^\s\d.,;:!?()\-–—/]{3,})(?:\s+(\d{4}))?/gu)) {
    const mo = monthOfWord(m[2], w)
    if (!mo) continue
    const day = m[1] ? Number(m[1]) : null
    const y = m[3] ? Number(m[3]) : null
    if (y !== null) {
      if (day && day <= 31) {
        const iso = `${y}-${pad(mo)}-${pad(day)}`
        if (isIsoDate(iso)) pts.push({ from: iso, to: iso, pos: m.index ?? 0 })
      } else pts.push({ from: `${y}-${pad(mo)}-01`, to: lastDayOfMonth(y, mo), pos: m.index ?? 0 })
    } else
      pts.push({
        from: '',
        to: '',
        pos: m.index ?? 0,
        noYear: true,
        month: mo,
        day: day && day <= 31 ? day : undefined,
      })
  }
  // sam rok: „2025”, „2025 r.”, „rok 2025” (gdy nie był już częścią innej daty)
  for (const m of n.matchAll(/\b(20\d{2}|19\d{2})\b(?!\s*(?:zl|pln|eur|euro|uah|grn|hrn|грн|гривен|€|,\d))/g)) {
    const pos = m.index ?? 0
    const used = pts.some(p => !p.noYear && pos >= p.pos && pos <= p.pos + 12 && p.from.startsWith(m[1]))
    if (used) continue
    const y = Number(m[1])
    pts.push({ from: `${y}-01-01`, to: `${y}-12-31`, pos })
  }
  if (!pts.length) return null
  pts.sort((a, b) => a.pos - b.pos)
  // rok dla zapisów bez roku: najbliższy rok podany dalej w tekście, inaczej ostatni taki miesiąc przed dzisiaj
  const laterYear = (i: number) =>
    pts
      .slice(i + 1)
      .find(p => !p.noYear)
      ?.from.slice(0, 4)
  const resolved: { from: string; to: string }[] = []
  pts.forEach((p, i) => {
    if (!p.noYear) return resolved.push({ from: p.from, to: p.to })
    const given = laterYear(i)
    let y = given ? Number(given) : thisYear
    const start = `${y}-${pad(p.month!)}-${p.day ? pad(p.day) : '01'}`
    if (!given && start > today) y -= 1
    const from = `${y}-${pad(p.month!)}-${p.day ? pad(p.day) : '01'}`
    const to = p.day ? from : lastDayOfMonth(y, p.month!)
    if (isIsoDate(from)) resolved.push({ from, to })
  })
  if (!resolved.length) return null
  const first = resolved[0]
  const second = resolved.find((r, i) => i > 0 && r.to >= first.from)
  let from = first.from
  let to = second ? second.to : first.to
  // „od listopada do lutego” bez roku: początek w poprzednim roku
  if (second && second.to < first.from) to = first.to
  if (to < from) [from, to] = [to, from]
  return { from, to }
}

// ───────────── rozpoznanie rodzaju i polecenia ─────────────

/** Szablon pasujący do tekstu (najwięcej trafionych słów); null, gdy nic nie pasuje. */
export function detectTemplate(text: string, templates: readonly InspectionTemplate[]): InspectionTemplate | null {
  const n = ` ${normText(text)} `
  let best: InspectionTemplate | null = null
  let score = 0
  for (const t of templates) {
    const s = t.keywords.reduce((acc, k) => acc + (n.includes(normText(k)) ? normText(k).length : 0), 0)
    if (s > score) {
      score = s
      best = t
    }
  }
  return best
}

/** Czy wiadomość to polecenie „mam kontrolę …, przygotuj dokumenty”. */
export function isInspectionCommand(text: string, w: { topic: readonly string[]; intent: readonly string[] }): boolean {
  const n = ` ${normText(text)} `
  return w.topic.some(k => n.includes(normText(k))) && w.intent.some(k => n.includes(normText(k)))
}

// ───────────── stan pozycji ─────────────

/** found = rekordy z programu + dołączone dokumenty, które nadal istnieją. */
export function itemStatus(state: ItemState | undefined, found: number): ItemStatus {
  if (state?.na) return 'na'
  if (found > 0) return 'ok'
  return state?.requested_at ? 'requested' : 'missing'
}

export function summarize(statuses: ItemStatus[]): { ok: number; missing: number; requested: number; na: number } {
  return {
    ok: statuses.filter(s => s === 'ok').length,
    missing: statuses.filter(s => s === 'missing').length,
    requested: statuses.filter(s => s === 'requested').length,
    na: statuses.filter(s => s === 'na').length,
  }
}

/** Oczyszczony stan pozycji z żądania (PATCH). */
export function cleanItemState(v: unknown): ItemState | null {
  if (!v || typeof v !== 'object') return null
  const r = v as Record<string, unknown>
  const out: ItemState = {}
  if (r.na === true) out.na = true
  if (Array.isArray(r.docs))
    out.docs = [
      ...new Set(r.docs.filter((d): d is string => typeof d === 'string' && /^[0-9a-f-]{36}$/i.test(d))),
    ].slice(0, 200)
  if (typeof r.note === 'string' && r.note.trim()) out.note = r.note.trim().slice(0, 1000)
  if (typeof r.requested_at === 'string' && !Number.isNaN(Date.parse(r.requested_at))) out.requested_at = r.requested_at
  return out
}

/** Pozycje dopisane z pisma urzędu (bez dubli z szablonem i między sobą). */
export function cleanExtraItems(v: unknown, existingLabels: string[] = []): ExtraItem[] {
  if (!Array.isArray(v)) return []
  const seen = new Set(existingLabels.map(normText))
  const out: ExtraItem[] = []
  for (const x of v) {
    if (!x || typeof x !== 'object') continue
    const r = x as Record<string, unknown>
    const label = typeof r.label === 'string' ? r.label.replace(/\s+/g, ' ').trim().slice(0, 200) : ''
    if (!label || seen.has(normText(label))) continue
    seen.add(normText(label))
    out.push({ key: `x${out.length + 1}`, label, statement: r.statement === true })
    if (out.length >= 30) break
  }
  return out
}

/** Pozycje kontroli: szablon + dopisane z pisma. */
export function inspectionItems(
  template: InspectionTemplate | undefined,
  catalog: Record<string, InspectionItemDef>,
  extra: ExtraItem[],
): InspectionItemDef[] {
  const base = (template?.items ?? []).map(k => catalog[k]).filter((x): x is InspectionItemDef => !!x)
  return [...base, ...extra.map(e => ({ key: e.key, label: e.label, statement: e.statement }))]
}

// ───────────── odczyt pisma przez AI ─────────────

export interface NoticeProposal {
  kind: string
  title: string | null
  authority: string | null
  from: string | null
  to: string | null
  deadline: string | null
  summary: string | null
  /** Pozycje szablonu, o które urząd prosi */
  items: string[]
  /** Dokumenty z pisma, których nie ma w szablonie */
  extra: ExtraItem[]
}

/** Odpowiedź AI (JSON) → propozycja kontroli; nieznany rodzaj = fallback. */
export function cleanNoticeProposal(
  j: Record<string, unknown>,
  templates: readonly InspectionTemplate[],
  catalog: Record<string, InspectionItemDef>,
  fallbackKind: string,
): NoticeProposal {
  const s = (v: unknown, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const kind = templates.some(t => t.key === j.kind) ? String(j.kind) : fallbackKind
  const items = Array.isArray(j.items) ? j.items.filter((k): k is string => typeof k === 'string' && !!catalog[k]) : []
  const tpl = templates.find(t => t.key === kind)
  const labels = inspectionItems(tpl, catalog, []).map(i => i.label)
  let from = isIsoDate(j.period_from) ? j.period_from : null
  let to = isIsoDate(j.period_to) ? j.period_to : null
  if (from && to && to < from) [from, to] = [to, from]
  return {
    kind,
    title: s(j.title, 200),
    authority: s(j.authority, 200),
    from,
    to,
    deadline: isIsoDate(j.deadline) ? j.deadline : null,
    summary: s(j.summary, 1500),
    items: [...new Set(items)],
    extra: cleanExtraItems(j.extra, labels),
  }
}

/** Nazwa pliku/folderu w paczce ZIP: bez znaków niedozwolonych w Windows. */
export function zipSafe(s: string, max = 80): string {
  return (
    s
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
      .replace(/[. ]+$/, '') || 'plik'
  )
}

/** Unikalna nazwa w folderze („faktura.pdf”, „faktura (2).pdf”). */
export function uniqueName(name: string, used: Set<string>): string {
  let out = name
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let i = 2; used.has(out.toLowerCase()); i++) out = `${base} (${i})${ext}`
  used.add(out.toLowerCase())
  return out
}

/** Wiersz CSV (średnik, cudzysłowy). */
export function csvRow(cells: (string | number | null | undefined)[]): string {
  return cells
    .map(c => {
      const v = c == null ? '' : typeof c === 'number' ? String(c) : noFormula(String(c))
      return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v
    })
    .join(';')
}
