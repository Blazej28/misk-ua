import { colName } from '@/lib/export/xlsx-write'
import { flattenBlocks, type EngineLabels } from './engine'
import type { DataTable, Step, TableBrief, Value } from './types'
import { isEmpty, text, toDate, toNum } from './values'
import { detectKind } from './suggest'

/**
 * Odczyt plików do analizy (w przeglądarce): Excel – wszystkie arkusze, CSV/TXT.
 * Wykrywa wiersz nagłówka (wiersze tytułowe nad nim są pomijane); arkusz bez nagłówków dostaje
 * nazwy kolumn jak w Excelu (A, B, C…).
 */

export const MAX_ANALYSIS_FILE = 50 * 1024 * 1024
export const MAX_ANALYSIS_FILES = 10
export const ANALYSIS_ACCEPT = '.xlsx,.xlsm,.csv,.txt,.tsv'

const DATE_HEADER = /(^|\s)(data|date|dátum|datum|дата|termin|splatnost)/i

/** Komórki z czytnika (lib/import) → wartości tabeli. */
function cell(v: unknown): Value {
  if (v === null || v === undefined) return null
  if (typeof v === 'number' || typeof v === 'boolean') return v
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  const s = String(v)
  return s.trim() === '' ? null : s
}

const isHeaderLike = (v: Value) =>
  typeof v === 'string' && toNum(v) === null && !toDate(v, false) && v.trim().length <= 80

/** Indeks wiersza nagłówka albo -1 (brak nagłówka). */
export function detectHeader(rows: Value[][]): number {
  const look = rows.slice(0, 30)
  const width = Math.max(0, ...look.map(r => r.filter(v => !isEmpty(v)).length))
  if (width < 2) return -1
  for (let i = 0; i < Math.min(look.length, 15); i++) {
    const filled = look[i].filter(v => !isEmpty(v))
    if (filled.length < Math.max(2, Math.ceil(width * 0.5))) continue
    if (!filled.every(isHeaderLike)) continue
    // pod nagłówkiem musi być coś, co wygląda na dane (liczba albo data)
    const next = look.slice(i + 1, i + 6)
    if (next.some(r => r.some(v => typeof v === 'number' || toNum(v) !== null || !!toDate(v, false)))) return i
  }
  return -1
}

export function tableFromRows(id: string, name: string, raw: unknown[][]): DataTable | null {
  let rows: Value[][] = raw.map(r => (r ?? []).map(cell))
  rows = rows.filter(r => r.some(v => !isEmpty(v)))
  if (!rows.length) return null
  const width = Math.max(...rows.map(r => r.length))
  const h = detectHeader(rows)
  let columns: string[]
  if (h > -1) {
    const head = rows[h]
    columns = []
    for (let i = 0; i < width; i++) {
      let c = text(head[i]).replace(/\s+/g, ' ').trim() || colName(i)
      if (columns.includes(c)) c = `${c} (${colName(i)})`
      columns.push(c)
    }
    rows = rows.slice(h + 1)
  } else {
    columns = Array.from({ length: width }, (_, i) => colName(i))
    // tytuł nad danymi („Zapisy księgowe”): wiersz z jedną komórką tekstu, gdy dane są szersze
    while (
      rows.length > 1 &&
      width > 3 &&
      rows[0].filter(v => !isEmpty(v)).length === 1 &&
      typeof rows[0].find(v => !isEmpty(v)) === 'string'
    )
      rows = rows.slice(1)
  }
  // puste kolumny na końcu
  let last = width - 1
  while (last > 0 && rows.every(r => isEmpty(r[last])) && /^[A-Z]+$/.test(columns[last])) last--
  columns = columns.slice(0, last + 1)
  rows = rows.map(r => Array.from({ length: columns.length }, (_, i) => r[i] ?? null))
  // liczby seryjne Excela w kolumnach z datą → „RRRR-MM-DD”
  columns.forEach((c, i) => {
    if (!DATE_HEADER.test(c)) return
    const nums = rows.filter(r => typeof r[i] === 'number')
    if (nums.length && nums.every(r => toDate(r[i]) !== null))
      for (const r of rows) if (typeof r[i] === 'number') r[i] = toDate(r[i])
  })
  return { id, name, columns, rows }
}

/** Pliki, które przyjmujemy (przeciągnięcie pliku omija filtr okna wyboru, więc sprawdzamy jeszcze raz). */
const ALLOWED_EXT = /\.(xlsx|xlsm|csv|txt|tsv)$/i
const OLD_EXT = /\.(xls|xlsb|ods|numbers)$/i

/**
 * Rozpoznanie pliku po zawartości, nie po nazwie: program (.exe) albo inny plik z podmienioną końcówką
 * nie zostanie wczytany. Excel .xlsx/.xlsm to archiwum zip („PK”), stary .xls to „D0 CF 11 E0”.
 */
export function sniffAnalysisFile(
  name: string,
  head: Uint8Array,
): 'ok' | 'bad_type' | 'old_format' | 'not_excel' | 'not_text' {
  const lower = name.toLowerCase()
  const starts = (...b: number[]) => b.every((x, i) => head[i] === x)
  const ole = starts(0xd0, 0xcf, 0x11, 0xe0)
  if (OLD_EXT.test(lower)) return 'old_format'
  if (!ALLOWED_EXT.test(lower)) return 'bad_type'
  if (/\.(xlsx|xlsm)$/.test(lower)) {
    if (ole) return 'old_format' // stary .xls z nazwą .xlsx
    return starts(0x50, 0x4b, 0x03, 0x04) ? 'ok' : 'not_excel'
  }
  // CSV/TXT: tekst bez bajtów zerowych (UTF-16 z BOM też jest tekstem) i bez sygnatur programów/archiwów
  const utf16 = starts(0xff, 0xfe) || starts(0xfe, 0xff)
  if (
    ole ||
    starts(0x4d, 0x5a) || // MZ – program Windows (.exe, .dll)
    starts(0x7f, 0x45, 0x4c, 0x46) || // ELF – program Linux
    starts(0x50, 0x4b, 0x03, 0x04) || // zip (np. .xlsx z nazwą .csv – wtedy trzeba zmienić nazwę)
    starts(0x25, 0x50, 0x44, 0x46) || // %PDF
    starts(0xcf, 0xfa, 0xed, 0xfe) || // Mach-O – program macOS
    (!utf16 && head.slice(0, 8192).includes(0))
  )
    return 'not_text'
  return 'ok'
}

/** Co pominięto ze względów bezpieczeństwa (np. makra) – informacja przy pliku. */
export type SafetyNote = 'macros' | 'embedded' | 'external'

/** Wczytuje pliki do tabel: T1, T2… (każdy arkusz to osobna tabela). */
export async function readAnalysisFiles(files: File[], startIndex = 1): Promise<DataTable[]> {
  const out: DataTable[] = []
  let n = startIndex
  for (const file of files) {
    if (file.size > MAX_ANALYSIS_FILE) throw new Error(`too_big:${file.name}`)
    const lower = file.name.toLowerCase()
    const bytes = new Uint8Array(await file.arrayBuffer())
    const kind = sniffAnalysisFile(file.name, bytes.subarray(0, 8192))
    if (kind !== 'ok') throw new Error(`${kind}:${file.name}`)
    if (/\.(xlsx|xlsm)$/.test(lower)) {
      const { readXlsxSheets, inspectXlsx } = await import('@/lib/import/xlsx')
      const safety = inspectXlsx(bytes)
      const notes = (Object.keys(safety) as SafetyNote[]).filter(k => safety[k])
      const sheets = readXlsxSheets(bytes)
      for (const s of sheets) {
        const name = sheets.length > 1 ? `${file.name} – ${s.name}` : file.name
        const t = tableFromRows(`T${n}`, name, s.rows as unknown[][])
        if (t) {
          out.push(notes.length ? { ...t, safety: notes } : t)
          n++
        }
      }
    } else {
      const { decodeText, parseCsv } = await import('@/lib/import/text')
      const t = tableFromRows(`T${n}`, file.name, parseCsv(decodeText(bytes)))
      if (t) {
        out.push(t)
        n++
      }
    }
  }
  return out
}

function columnType(rows: Value[][], i: number): TableBrief['columns'][number]['type'] {
  let filled = 0
  let nums = 0
  let dates = 0
  for (const r of rows.slice(0, 500)) {
    const v = r[i]
    if (isEmpty(v)) continue
    filled++
    if (typeof v === 'string' && toDate(v, false)) dates++
    else if (toNum(v) !== null) nums++
  }
  if (!filled) return 'pusta'
  if (dates / filled >= 0.6) return 'data'
  if (nums / filled >= 0.6) return 'liczba'
  return 'tekst'
}

/** Opis tabel dla AI: nazwy i typy kolumn, liczba wierszy i do `sampleRows` przykładowych wierszy (z początku i z dalszej części). */
export function briefOf(t: DataTable, sampleRows = 20): TableBrief {
  const pick: Value[][] = []
  // wydruk blokowy (mało wypełnionych komórek): więcej kolejnych wierszy z początku, żeby było widać cały blok
  const blocky = isBlocky(t)
  if (blocky) sampleRows = 45
  const kind = detectKind(t)
  const head = t.rows.slice(0, Math.ceil(sampleRows * (blocky ? 0.8 : 0.6)))
  pick.push(...head)
  const rest = t.rows.slice(head.length)
  const need = sampleRows - head.length
  if (rest.length && need > 0) {
    const step = Math.max(1, Math.floor(rest.length / need))
    for (let i = 0; i < rest.length && pick.length < sampleRows; i += step) pick.push(rest[i])
  }
  return {
    id: t.id,
    name: t.name,
    rowCount: t.rows.length,
    ...(t.flattened ? { flattened: t.flattened } : {}),
    columns: t.columns.map((c, i) => ({ name: c, type: columnType(t.rows, i) })),
    sample: pick.map(r => r.map(v => (typeof v === 'string' && v.length > 60 ? `${v.slice(0, 60)}…` : v))),
    ...(blocky ? { labels: repeatedLabels(t), blockStart: guessBlockStart(t) } : {}),
    ...(kind !== 'generic' ? { kind } : {}),
  }
}

/**
 * Opis zaczynający blok: spośród opisów powtarzających się najczęściej (tyle razy, ile jest bloków) ten,
 * który pojawia się najwcześniej – czyli leży w pierwszym wierszu bloku. Przy kilku w tym samym wierszu
 * wygrywa opis z dwukropkiem („Suma:”), potem najbardziej na prawo.
 */
export function guessBlockStart(t: DataTable): TableBrief['blockStart'] {
  const stats = new Map<string, { col: number; value: string; count: number; first: number; withNum: number }>()
  t.rows.forEach((r, ri) => {
    // opis początku bloku stoi w wierszu z kwotami (nie w wierszu z samym nazwiskiem czy stawką)
    const num = r.some(v => typeof v === 'number') ? 1 : 0
    r.forEach((v, ci) => {
      if (typeof v !== 'string' || isEmpty(v) || toNum(v) !== null || v.length > 60) return
      const k = `${ci}\u0001${v.trim()}`
      const e = stats.get(k)
      if (e) {
        e.count++
        e.withNum += num
      } else stats.set(k, { col: ci, value: v.trim(), count: 1, first: ri, withNum: num })
    })
  })
  const all = [...stats.values()].filter(e => e.count >= 2 && e.withNum === e.count)
  if (!all.length) return undefined
  const n = Math.max(...all.map(e => e.count))
  const best = all
    .filter(e => e.count === n)
    .sort(
      (a, b) => a.first - b.first || Number(b.value.endsWith(':')) - Number(a.value.endsWith(':')) || b.col - a.col,
    )[0]
  return { col: t.columns[best.col], value: best.value, count: best.count }
}

/** Średnio mniej niż 35% wypełnionych komórek w wierszu – układ wydruku, nie zwykła tabela. */
function isBlocky(t: DataTable): boolean {
  if (t.columns.length < 6 || t.rows.length < 20) return false
  const rows = t.rows.slice(0, 500)
  const filled = rows.reduce((n, r) => n + r.filter(v => !isEmpty(v)).length, 0)
  return filled / (rows.length * t.columns.length) < 0.35
}

/**
 * Opisy powtarzające się w kolumnach tekstowych (np. „wynagr.zasad./m”, „Suma:”, „Podsumowanie:”) z liczbą
 * wystąpień – AI rozpoznaje z nich układ bloków. Tylko wartości występujące co najmniej 3 razy (nazwiska
 * na wydruku są raz na osobę, więc nie trafiają do opisu).
 */
function repeatedLabels(t: DataTable): NonNullable<TableBrief['labels']> {
  const out: NonNullable<TableBrief['labels']> = []
  t.columns.forEach((c, i) => {
    const counts = new Map<string, number>()
    for (const r of t.rows) {
      const v = r[i]
      if (typeof v !== 'string' || isEmpty(v) || toNum(v) !== null || v.length > 60) continue
      counts.set(v.trim(), (counts.get(v.trim()) ?? 0) + 1)
    }
    const top = [...counts.entries()]
      .filter(([, n]) => n >= 3)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 25)
    if (top.length) out.push({ col: c, top })
  })
  return out
}

type BlocksStep = Extract<Step, { op: 'blocks' }>

const STOP_RE = /^(podsumowanie|razem|ogółem|ogolem|łącznie|lacznie|suma ogółem)\b/i
const ORDINAL_RE = /^\s*\d+\.?\s*$/

/**
 * Gotowy krok „blocks” dla typowego wydruku listy płac (np. sPrint): blok zaczyna opis z pierwszego wiersza
 * bloku („Suma:”), kończy „Podsumowanie:”, nazwisko z „[AKRONIM]” jest nad blokami, a numer listy stoi
 * w wierszu z Lp. Zwraca undefined, gdy tabela nie wygląda na taki wydruk.
 */
export function suggestBlocks(t: DataTable): BlocksStep | undefined {
  if (!isBlocky(t)) return undefined
  const start = guessBlockStart(t)
  if (!start || start.count < 2) return undefined
  const si = t.columns.indexOf(start.col)
  const hasNum = (r: Value[]) => r.some(v => typeof v === 'number')
  // kolumna z nazwiskiem: najwięcej wartości z „[…]” w wierszach bez kwot
  let carryCol = -1
  let best = 0
  t.columns.forEach((_, i) => {
    if (i === si) return
    let n = 0
    for (const r of t.rows) if (!hasNum(r) && typeof r[i] === 'string' && /\[[^\]]+\]/.test(r[i] as string)) n++
    if (n > best) {
      best = n
      carryCol = i
    }
  })
  // kolumna Lp. („1.”, „2.”…) i numer dokumentu obok w tym samym wierszu
  let lpCol = -1
  t.columns.forEach((_, i) => {
    if (lpCol > -1 || i === carryCol) return
    const vals = t.rows.map(r => r[i]).filter(v => !isEmpty(v))
    if (vals.length >= 2 && vals.filter(v => ORDINAL_RE.test(text(v))).length / vals.length >= 0.9) lpCol = i
  })
  if (best < 2 && lpCol < 0) return undefined
  const head = (i: number) => t.columns[i]
  const stop: BlocksStep['stop'] = []
  t.columns.forEach((c, i) => {
    const seen = new Set<string>()
    for (const r of t.rows) {
      const v = r[i]
      if (typeof v !== 'string' || !STOP_RE.test(v.trim()) || seen.has(v.trim())) continue
      seen.add(v.trim())
      if (stop.length < 5) stop.push({ col: c, op: 'eq', value: v.trim() })
    }
  })
  const personName = carryCol > -1 ? head(carryCol).split('[')[0].trim() || 'Osoba' : 'Osoba'
  const docCol = carryCol > -1 ? carryCol : -1
  return {
    op: 'blocks',
    start: [{ col: start.col, op: 'eq', value: start.value }],
    ...(stop.length ? { stop } : {}),
    ...(best >= 2
      ? { carry: [{ col: head(carryCol), as: personName, when: { col: head(carryCol), op: 'contains', value: '[' } }] }
      : {}),
    ...(lpCol > -1 && docCol > -1
      ? {
          fields: [
            {
              col: head(docCol),
              as: /lista płac/i.test(head(docCol)) ? 'Lista płac' : 'Dokument',
              when: { col: head(lpCol), op: 'not_empty' },
            },
          ],
        }
      : {}),
  }
}

/** Wydruk listy płac rozkładany od razu przy wczytaniu: jeden wiersz na blok, opisy z kwotami jako kolumny. */
export function autoFlatten(t: DataTable, L: EngineLabels): DataTable {
  const step = suggestBlocks(t)
  if (!step) return t
  try {
    const s = flattenBlocks({ name: t.name, columns: t.columns, rows: t.rows }, step, L)
    if (s.rows.length < 2 || s.columns.length < 4) return t
    return { ...t, columns: s.columns, rows: s.rows, flattened: s.rows.length }
  } catch {
    return t
  }
}
