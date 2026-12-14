import { unzipSync, strFromU8 } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import type { Cell } from './tabular'

/**
 * Minimalny odczyt pierwszego arkusza z pliku Excel (.xlsx) do tabeli wierszy.
 * Wystarcza do eksportów z programów do faktur (tekst, liczby, daty jako liczby seryjne Excela).
 */

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  isArray: name => ['sheet', 'Relationship', 'si', 'r', 'row', 'c'].includes(name),
})

type Node = Record<string, unknown>

const MAX_CELLS = 2_000_000

/** Tekst z elementu <si>/<is> (zwykły <t> albo kilka fragmentów <r><t>). */
function richText(n: unknown): string {
  if (n === null || n === undefined) return ''
  if (typeof n === 'string') return n
  const node = n as Node
  if (node.t !== undefined) return textOf(node.t)
  if (Array.isArray(node.r)) return (node.r as Node[]).map(r => textOf(r.t)).join('')
  return ''
}
function textOf(t: unknown): string {
  if (t === null || t === undefined) return ''
  if (typeof t === 'object') return String((t as Node)['#text'] ?? '')
  return String(t)
}

/** „AB12” → indeks kolumny 27. */
function colIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase()
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

function openBook(bytes: Uint8Array) {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, { filter: f => f.name.startsWith('xl/') })
  } catch {
    throw new Error('Nie udało się otworzyć pliku Excel. Zapisz go ponownie jako .xlsx albo .csv.')
  }
  const xml = (path: string): Node | null => (files[path] ? (parser.parse(strFromU8(files[path])) as Node) : null)
  const wb = xml('xl/workbook.xml')
  const rels = xml('xl/_rels/workbook.xml.rels')
  const list = (((wb?.workbook as Node)?.sheets as Node)?.sheet as Node[] | undefined) ?? []
  const relList = ((rels?.Relationships as Node)?.Relationship as Node[] | undefined) ?? []
  const sheets = list.map((sh, i) => {
    const rel = relList.find(r => r['@Id'] === sh['@id'])
    let path = `xl/worksheets/sheet${i + 1}.xml`
    if (rel?.['@Target']) {
      const target = String(rel['@Target']).replace(/^\//, '')
      path = target.startsWith('xl/') ? target : `xl/${target}`
    }
    return { name: String(sh['@name'] ?? ''), path }
  })
  if (!sheets.length) sheets.push({ name: '', path: 'xl/worksheets/sheet1.xml' })
  const sst = xml('xl/sharedStrings.xml')
  const shared = (((sst?.sst as Node)?.si ?? []) as unknown[]).map(richText)
  return { files, xml, sheets, shared }
}

export function readXlsx(bytes: Uint8Array): Cell[][] {
  const book = openBook(bytes)
  const first = book.sheets[0]
  if (!book.files[first.path]) throw new Error('W pliku Excel nie znaleziono arkusza z danymi.')
  return sheetRows(book, first.path)
}

/** Wszystkie arkusze skoroszytu (nazwa zakładki + wiersze), np. baza kodów z zakładką na kategorię. */
export function readXlsxSheets(bytes: Uint8Array): { name: string; rows: Cell[][] }[] {
  const book = openBook(bytes)
  let total = 0
  return book.sheets
    .filter(s => book.files[s.path])
    .map(s => {
      const rows = sheetRows(book, s.path, MAX_CELLS - total)
      total += rows.reduce((n, r) => n + r.length, 0)
      return { name: s.name, rows }
    })
}

function sheetRows(book: ReturnType<typeof openBook>, sheetPath: string, limit = MAX_CELLS): Cell[][] {
  const { xml, shared } = book

  const sheet = xml(sheetPath)
  const rows = (((sheet?.worksheet as Node)?.sheetData as Node)?.row ?? []) as Node[]
  const out: Cell[][] = []
  let cells = 0
  for (const row of rows) {
    const rIdx = Number(row['@r'] ?? out.length + 1) - 1
    const line: Cell[] = []
    for (const c of (row.c ?? []) as Node[]) {
      if (++cells > limit) throw new Error('Arkusz jest za duży. Podziel eksport na krótsze okresy.')
      const ref = String(c['@r'] ?? '')
      const ci = ref ? colIndex(ref) : line.length
      const t = c['@t'] as string | undefined
      const v = textOf(c.v)
      let value: Cell
      if (t === 's') value = shared[Number(v)] ?? ''
      else if (t === 'inlineStr') value = richText(c.is)
      else if (t === 'b') value = v === '1'
      else if (t === 'str' || t === 'e') value = v
      else value = v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : v
      line[ci] = value
    }
    if (rIdx >= 0 && rIdx < 1_000_000) out[rIdx] = line
  }
  // Uzupełnij dziury (puste wiersze/komórki) wartością null
  return Array.from(out, r => Array.from(r ?? [], v => (v === undefined ? null : v)))
}
