import { strFromU8, unzipSync } from 'fflate'

/**
 * Tekst z arkusza (Excel .xlsx, CSV, TXT) do odczytu przez AI: wiersze jako kolumny rozdzielone tabulatorem.
 * Stary Excel (.xls) i inne formaty binarne → null.
 */
const MAX_ROWS = 400
const MAX_CHARS = 40_000

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

export function xlsxText(bytes: Uint8Array): string | null {
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(bytes, {
      filter: f =>
        f.name === 'xl/sharedStrings.xml' ||
        f.name === 'xl/workbook.xml' ||
        /^xl\/worksheets\/sheet\d+\.xml$/.test(f.name),
    })
  } catch {
    return null
  }
  const shared: string[] = []
  const ss = files['xl/sharedStrings.xml'] ? strFromU8(files['xl/sharedStrings.xml']) : ''
  for (const si of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    shared.push(decodeXml([...si[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join('')))
  }
  const wb = files['xl/workbook.xml'] ? strFromU8(files['xl/workbook.xml']) : ''
  const names = [...wb.matchAll(/<sheet [^>]*name="([^"]*)"/g)].map(m => decodeXml(m[1]))
  const sheets = Object.keys(files)
    .filter(n => n.startsWith('xl/worksheets/'))
    .sort((a, b) => Number(/(\d+)\.xml$/.exec(a)![1]) - Number(/(\d+)\.xml$/.exec(b)![1]))
  if (!sheets.length) return null
  const out: string[] = []
  sheets.forEach((path, si) => {
    const xml = strFromU8(files[path])
    out.push(`### Arkusz: ${names[si] ?? `Arkusz ${si + 1}`}`)
    let rows = 0
    for (const row of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      if (rows++ >= MAX_ROWS) {
        out.push('… (dalsze wiersze pominięte)')
        break
      }
      const cells: string[] = []
      for (const c of row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1]
        const inner = c[2] ?? ''
        const ref = /r="([A-Z]+)\d+"/.exec(attrs)?.[1] ?? ''
        const type = /t="([^"]+)"/.exec(attrs)?.[1]
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1]
        let val = ''
        if (type === 's' && v !== undefined) val = shared[Number(v)] ?? ''
        else if (type === 'inlineStr')
          val = decodeXml([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(m => m[1]).join(''))
        else if (v !== undefined) val = decodeXml(v)
        const idx = ref ? colIndex(ref) : cells.length
        while (cells.length < idx) cells.push('')
        cells[idx] = val.replace(/[\t\n\r]+/g, ' ').trim()
      }
      if (cells.some(Boolean)) out.push(cells.join('\t'))
    }
  })
  return out.join('\n').slice(0, MAX_CHARS)
}

export function spreadsheetText(bytes: Uint8Array, mime: string): string | null {
  if (mime === 'text/csv' || mime === 'text/plain') {
    const t = new TextDecoder('utf-8').decode(bytes)
    return t.split('\n').slice(0, MAX_ROWS).join('\n').slice(0, MAX_CHARS)
  }
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return xlsxText(bytes)
  return null
}
