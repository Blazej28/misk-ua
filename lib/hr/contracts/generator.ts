import { PDFDocument, PDFHexString, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { RT } from './register-texts'
import { parseContract, type Block, type Seg } from './templates'

export { DEFAULT_SUBJECT, formatAddress, isFemale, nextContractNumber, type ContractData } from './templates'

/**
 * Składa PDF umowy z gotowej treści (szablon z wstawionymi danymi, znaczniki opisane w templates.ts).
 * Krótka umowa mieści się na jednej stronie A4 (czcionka zmniejsza się do 8,5 pt), dłuższa przechodzi
 * na kolejne strony w normalnym rozmiarze. Na górze pierwszej strony dane firmy, na dole numer strony.
 */

const A4: [number, number] = [595.28, 841.89]
const M = { x: 48, top: 40, bottom: 40 }
const INK = rgb(0.1, 0.1, 0.1)
const MUTED = rgb(0.35, 0.35, 0.35)
const MIN_ONE_PAGE = 8.5
const BASE = 10

interface Fonts {
  regular: PDFFont
  bold: PDFFont
}

export interface ContractHeader {
  name: string
  address: string
  nip: string | null
}

type Word = { t: string; font: PDFFont; space: boolean }

function words(segs: Seg[], f: Fonts): Word[] {
  const out: Word[] = []
  let pendingSpace = false
  for (const s of segs) {
    for (const p of s.t.split(/(\s+)/)) {
      if (!p) continue
      if (/^\s+$/.test(p)) {
        pendingSpace = true
        continue
      }
      out.push({ t: p, font: s.b ? f.bold : f.regular, space: pendingSpace && out.length > 0 })
      pendingSpace = false
    }
  }
  return out
}

function wrap(ws: Word[], size: number, width: number) {
  const lines: Word[][] = []
  let line: Word[] = []
  let w = 0
  for (const word of ws) {
    const ww = word.font.widthOfTextAtSize(word.t, size)
    const sp = word.space ? word.font.widthOfTextAtSize(' ', size) : 0
    if (line.length && w + sp + ww > width) {
      lines.push(line)
      line = [{ ...word, space: false }]
      w = ww
    } else {
      line.push(word)
      w += (line.length > 1 ? sp : 0) + ww
    }
  }
  if (line.length) lines.push(line)
  return lines
}

const lineWidth = (line: Word[], size: number) =>
  line.reduce(
    (s, w, i) => s + (i && w.space ? w.font.widthOfTextAtSize(' ', size) : 0) + w.font.widthOfTextAtSize(w.t, size),
    0,
  )

/**
 * Układa treść i zwraca liczbę stron. Gdy doc = null, tylko liczy (pomiar), inaczej rysuje.
 */
function layout(doc: PDFDocument | null, blocks: Block[], head: ContractHeader, f: Fonts, size: number): number {
  const W = A4[0] - 2 * M.x
  const lh = size * 1.32
  let page = null as PDFPage | null
  let pages = 0
  let y = 0

  const newPage = () => {
    pages++
    page = doc ? doc.addPage(A4) : null
    y = A4[1] - M.top
  }
  const ensure = (h: number) => {
    if (y - h < M.bottom) newPage()
  }

  newPage()
  // nagłówek z danymi firmy (prawa strona) – tylko na pierwszej stronie
  {
    const lines = [head.name, head.address, head.nip ? `${RT.taxIdLabel}: ${head.nip}` : ''].filter(Boolean)
    const hs = Math.max(7, size - 1)
    page?.drawLine({ start: { x: M.x, y }, end: { x: A4[0] - M.x, y }, thickness: 0.6, color: MUTED })
    let ly = y - hs * 1.4
    lines.forEach((t, i) => {
      const font = i === 0 ? f.bold : f.regular
      page?.drawText(t, { x: A4[0] - M.x - font.widthOfTextAtSize(t, hs), y: ly, size: hs, font, color: INK })
      ly -= hs * 1.25
    })
    page?.drawLine({
      start: { x: M.x, y: ly + hs * 0.3 },
      end: { x: A4[0] - M.x, y: ly + hs * 0.3 },
      thickness: 0.6,
      color: MUTED,
    })
    y = ly - hs * 0.6 - size * 1.2
  }

  const drawLines = (lines: Word[][], x0: number, sz: number, l: number, label?: string, labelX = M.x + sz * 0.3) => {
    lines.forEach((line, li) => {
      ensure(l)
      if (li === 0 && label) page?.drawText(label, { x: labelX, y: y - sz, size: sz, font: f.regular, color: INK })
      let x = x0
      line.forEach((w, i) => {
        if (i && w.space) x += w.font.widthOfTextAtSize(' ', sz)
        page?.drawText(w.t, { x, y: y - sz, size: sz, font: w.font, color: INK })
        x += w.font.widthOfTextAtSize(w.t, sz)
      })
      y -= l
    })
  }

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i]
    if (b.kind === 'page') {
      if (y < A4[1] - M.top) newPage()
    } else if (b.kind === 'gap') {
      y -= size * 0.45
    } else if (b.kind === 'title') {
      const ts = size + 5
      ensure(ts * 1.3)
      page?.drawText(b.text, {
        x: (A4[0] - f.bold.widthOfTextAtSize(b.text, ts)) / 2,
        y: y - ts,
        size: ts,
        font: f.bold,
        color: INK,
      })
      y -= ts * 1.3
    } else if (b.kind === 'heading') {
      // nagłówek nie zostaje sam na dole strony
      ensure(lh * 3)
      y -= size * 0.3
      page?.drawText(b.text, {
        x: (A4[0] - f.bold.widthOfTextAtSize(b.text, size)) / 2,
        y: y - size,
        size,
        font: f.bold,
        color: INK,
      })
      y -= lh + size * 0.15
    } else if (b.kind === 'para' || b.kind === 'item') {
      const sz = b.small ? Math.max(6.5, size - 1.5) : size
      const l = b.small ? sz * 1.28 : lh
      // podpunkt literowy „a)” – wcięty pod punktem numerowanym
      const sub = b.kind === 'item' && /^[a-z]\)$/.test(b.label) ? sz * 1.8 : 0
      const ind = b.kind === 'item' ? sz * 1.8 + sub : 0
      const lines = wrap(words(b.segs, f), sz, W - ind)
      drawLines(lines, M.x + ind, sz, l, b.kind === 'item' ? b.label : undefined, M.x + sz * 0.3 + sub)
      if (b.kind === 'item') y -= sz * 0.15
    } else if (b.kind === 'signatures') {
      const ss = Math.max(6, size - 2.5)
      const sw = 200
      ensure(size * 3.6 + ss * 3)
      y -= size * 3.4
      const label = (t: string, x: number) => {
        const ls = wrap(words([{ t }], f), ss, sw)
        ls.forEach((ln, k) => {
          const lw = lineWidth(ln, ss)
          let xx = x + (sw - lw) / 2
          ln.forEach((w, j) => {
            if (j && w.space) xx += w.font.widthOfTextAtSize(' ', ss)
            page?.drawText(w.t, { x: xx, y: y - ss - 2 - k * ss * 1.2, size: ss, font: w.font, color: MUTED })
            xx += w.font.widthOfTextAtSize(w.t, ss)
          })
        })
        return ls.length
      }
      page?.drawLine({ start: { x: M.x, y }, end: { x: M.x + sw, y }, thickness: 0.6, color: INK })
      let n = label(b.left, M.x)
      if (b.right !== undefined) {
        page?.drawLine({ start: { x: A4[0] - M.x - sw, y }, end: { x: A4[0] - M.x, y }, thickness: 0.6, color: INK })
        n = Math.max(n, label(b.right, A4[0] - M.x - sw))
      }
      y -= ss * 1.2 * n + size * 1.2
    }
  }
  return pages
}

/** Buduje PDF umowy z gotowej treści. Czcionki: TTF z polskimi znakami (Liberation Sans). */
export async function buildContractPdf(
  text: string,
  head: ContractHeader & { title: string },
  fontBytes: { regular: Uint8Array; bold: Uint8Array },
  opts: { watermark?: string | null } = {},
) {
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const f: Fonts = {
    regular: await doc.embedFont(fontBytes.regular, { subset: true }),
    bold: await doc.embedFont(fontBytes.bold, { subset: true }),
  }
  doc.setTitle(head.title)
  doc.setAuthor(head.name)
  doc.setCreator('MiSK – Moja Interaktywna Super Księgowa')
  const blocks = parseContract(text)
  const explicitBreak = blocks.some(b => b.kind === 'page')
  let size = BASE
  if (!explicitBreak) {
    // spróbuj zmieścić na jednej stronie, zmniejszając czcionkę; jak się nie da – normalny rozmiar i kolejne strony
    let s = BASE
    while (s > MIN_ONE_PAGE && layout(null, blocks, head, f, s) > 1) s -= 0.25
    size = layout(null, blocks, head, f, s) === 1 ? s : BASE
  }
  layout(doc, blocks, head, f, size)
  const pages = doc.getPages()
  // projekt (niezatwierdzona umowa): ukośny napis na każdej stronie, żeby nikt nie podpisał wersji roboczej
  if (opts.watermark) {
    const ws = 34
    const w = f.bold.widthOfTextAtSize(opts.watermark, ws)
    for (const p of pages) {
      p.drawText(opts.watermark, {
        x: (A4[0] - w * 0.7071) / 2,
        y: (A4[1] - w * 0.7071) / 2,
        size: ws,
        font: f.bold,
        color: rgb(0.85, 0.2, 0.2),
        opacity: 0.18,
        rotate: degrees(45),
      })
    }
  }
  if (pages.length > 1) {
    pages.forEach((p, i) => {
      const t = RT.pageLabel(i + 1, pages.length)
      p.drawText(t, {
        x: (A4[0] - f.regular.widthOfTextAtSize(t, 7.5)) / 2,
        y: 20,
        size: 7.5,
        font: f.regular,
        color: MUTED,
      })
    })
  }
  return { bytes: await saveCompatible(doc), fontSize: size, pages: pages.length }
}

/**
 * Zapis zgodny ze starszymi czytnikami PDF: klasyczna tablica xref (bez strumieni obiektów) i identyfikator
 * pliku w trailerze. Podpis.gov.pl odrzucał PDF zapisany domyślnie przez pdf-lib (strumienie obiektów)
 * komunikatem „Plik jest zabezpieczony hasłem – nie możesz go podpisać”.
 */
export async function saveCompatible(doc: PDFDocument): Promise<Uint8Array> {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  doc.context.trailerInfo.ID = doc.context.obj([PDFHexString.of(id), PDFHexString.of(id)])
  return doc.save({ useObjectStreams: false })
}

/**
 * Przepisuje gotowy PDF do zapisu, który przyjmie podpis.gov.pl: zdejmuje zabezpieczenie hasłem właściciela
 * (np. umowy z wFirmy są szyfrowane AES-256 z pustym hasłem do otwarcia, a gov.pl odpowiada wtedy
 * „Plik jest zabezpieczony hasłem”) i zapisuje strony w nowym pliku z klasyczną tablicą xref.
 * null = pliku nie da się otworzyć bez hasła (prawdziwe hasło do otwarcia) albo to nie jest poprawny PDF.
 */
export async function rewriteCompatible(bytes: Uint8Array): Promise<Uint8Array | null> {
  const cantoo = await import('@cantoo/pdf-lib')
  let src: Awaited<ReturnType<typeof cantoo.PDFDocument.load>>
  try {
    src = await cantoo.PDFDocument.load(bytes, { password: '', ignoreEncryption: false, updateMetadata: false })
  } catch {
    return null
  }
  const fresh = await cantoo.PDFDocument.create()
  const pages = await fresh.copyPages(src, src.getPageIndices())
  for (const page of pages) fresh.addPage(page)
  const title = src.getTitle()
  if (title) fresh.setTitle(title)
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('')
  fresh.context.trailerInfo.ID = fresh.context.obj([cantoo.PDFHexString.of(id), cantoo.PDFHexString.of(id)])
  return fresh.save({ useObjectStreams: false })
}
