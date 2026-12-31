import { PDFDocument, rgb, type PDFFont } from 'pdf-lib'

const A4: [number, number] = [595.28, 841.89]
const M = 50

/** Dzieli akapit na linie mieszczące się w szerokości (długie słowa – na znaki). */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = []
  for (const para of text.replace(/\r/g, '').split('\n')) {
    if (!para.trim()) {
      out.push('')
      continue
    }
    let line = ''
    for (const word of para.split(/(\s+)/)) {
      const next = line + word
      if (font.widthOfTextAtSize(next, size) <= width) {
        line = next
        continue
      }
      if (line.trim()) out.push(line.trimEnd())
      line = word.trimStart()
      while (font.widthOfTextAtSize(line, size) > width) {
        let i = line.length
        while (i > 1 && font.widthOfTextAtSize(line.slice(0, i), size) > width) i--
        out.push(line.slice(0, i))
        line = line.slice(i)
      }
    }
    out.push(line.trimEnd())
  }
  return out
}

/**
 * PDF A4 z fragmentu tekstu (Poczta → zaznacz tekst → „Zrób PDF”): tytuł, linijka „skąd” i treść z zawijaniem.
 * Czcionki TTF z polskimi, słowackimi i ukraińskimi znakami.
 */
export async function buildTextPdf(o: {
  title: string
  meta: string[]
  text: string
  fonts: { regular: Uint8Array; bold: Uint8Array }
  creator: string
}): Promise<Uint8Array> {
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const regular = await doc.embedFont(o.fonts.regular, { subset: true })
  const bold = await doc.embedFont(o.fonts.bold, { subset: true })
  doc.setTitle(o.title)
  doc.setCreator(o.creator)
  const width = A4[0] - 2 * M
  let page = doc.addPage(A4)
  let y = A4[1] - M
  const draw = (line: string, font: PDFFont, size: number, color = rgb(0.1, 0.1, 0.1)) => {
    if (y < M + size) {
      page = doc.addPage(A4)
      y = A4[1] - M
    }
    if (line) page.drawText(line, { x: M, y: y - size, size, font, color })
    y -= size * 1.45
  }
  for (const l of wrap(o.title, bold, 15, width)) draw(l, bold, 15)
  y -= 4
  for (const m of o.meta.filter(Boolean))
    for (const l of wrap(m, regular, 9, width)) draw(l, regular, 9, rgb(0.4, 0.4, 0.4))
  y -= 10
  page.drawLine({
    start: { x: M, y: y + 4 },
    end: { x: A4[0] - M, y: y + 4 },
    thickness: 0.5,
    color: rgb(0.8, 0.8, 0.8),
  })
  y -= 6
  for (const l of wrap(o.text, regular, 11, width)) draw(l, regular, 11)
  return doc.save()
}
