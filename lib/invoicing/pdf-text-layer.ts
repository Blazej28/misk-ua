import type { PDFFont, PDFPage } from 'pdf-lib'

/**
 * Niewidoczna warstwa tekstowa nad obrazem strony w PDF: z faktury da się zaznaczyć i skopiować
 * numer rachunku, NIP czy kwotę, działa szukanie w pliku i program księgowy odczyta tekst.
 * Wygląd się nie zmienia (tryb „invisible”, jak w skanach po OCR).
 */

/** Kawałek tekstu w jednej linijce; pozycja w ułamku szerokości i wysokości elementu. */
export interface TextRun {
  text: string
  x: number
  y: number
  w: number
  h: number
}

/** Ascent i descent Liberation Sans (w em): z nich wychodzi rozmiar pisma i linia bazowa. */
const ASCENT = 0.905
const DESCENT = 0.212

/** Tekst wpisany w pole (szkic faktury edytuje się na podglądzie w polach, a te nie mają węzłów tekstowych). */
function fieldText(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): string {
  if (el instanceof HTMLSelectElement) return el.selectedOptions[0]?.textContent?.trim() ?? ''
  if (el instanceof HTMLInputElement) {
    if (el.type === 'date') return el.value.split('-').reverse().join('.')
    if (!['text', 'number', 'tel', 'email', 'url', 'search'].includes(el.type)) return ''
  }
  return el.value
}

/** Tekst widoczny w elemencie, linijka po linijce (bez przycisków edycji `data-print-hide`). */
export function collectTextRuns(root: HTMLElement): TextRun[] {
  const box = root.getBoundingClientRect()
  if (!box.width || !box.height) return []
  const runs: TextRun[] = []
  for (const el of root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input, textarea, select',
  )) {
    const r = el.getBoundingClientRect()
    if (!r.width || !r.height || el.closest('[data-print-hide]')) continue
    const lines = fieldText(el).split('\n')
    const h = r.height / lines.length / box.height
    lines.forEach((text, n) => {
      if (text.trim())
        runs.push({
          text,
          x: (r.left - box.left) / box.width,
          y: (r.top - box.top) / box.height + n * h,
          w: r.width / box.width,
          h,
        })
    })
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement
    if (!parent || !node.textContent?.trim() || parent.closest('[data-print-hide], script, style, textarea, select'))
      continue
    const css = getComputedStyle(parent)
    if (css.visibility === 'hidden') continue
    const raw = node.textContent
    let line: { text: string; left: number; right: number; top: number; bottom: number } | null = null
    const flush = () => {
      if (line?.text.trim()) {
        runs.push({
          text: css.textTransform === 'uppercase' ? line.text.toUpperCase() : line.text,
          x: (line.left - box.left) / box.width,
          y: (line.top - box.top) / box.height,
          w: (line.right - line.left) / box.width,
          h: (line.bottom - line.top) / box.height,
        })
      }
      line = null
    }
    // Znak po znaku: numer rachunku albo długa nazwa może się łamać w środku wyrazu
    let i = 0
    for (const char of raw) {
      range.setStart(node, i)
      i += char.length
      range.setEnd(node, i)
      const r = range.getBoundingClientRect()
      if (!r.width || !r.height) continue
      if (line && Math.abs(r.top - line.top) > r.height / 2) flush()
      const c = /\s/.test(char) ? ' ' : char
      if (line) {
        line.text += c
        line.right = Math.max(line.right, r.right)
      } else line = { text: c, left: r.left, right: r.right, top: r.top, bottom: r.bottom }
    }
    flush()
  }
  return runs
}

/** Czcionka z polskimi i ukraińskimi znakami; do pliku trafiają tylko użyte litery. */
export async function loadTextLayerFont(): Promise<ArrayBuffer> {
  const res = await fetch(new URL('../hr/contracts/fonts/LiberationSans-Regular.ttf', import.meta.url), {
    // Wolne łącze nie może zatrzymać pobierania: bez czcionki PDF powstaje jak dawniej
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`czcionka: HTTP ${res.status}`)
  return res.arrayBuffer()
}

/** Dopisuje tekst na stronie w miejscu, w którym widać go na obrazie. `area` = położenie elementu w punktach PDF. */
export async function drawTextLayer(
  page: PDFPage,
  font: PDFFont,
  runs: TextRun[],
  area: { x: number; top: number; width: number; height: number },
): Promise<void> {
  const {
    TextRenderingMode,
    beginText,
    endText,
    popGraphicsState,
    pushGraphicsState,
    setCharacterSqueeze,
    setFontAndSize,
    setTextMatrix,
    setTextRenderingMode,
    showText,
  } = await import('pdf-lib')
  if (!runs.length) return
  const key = page.node.newFontDictionary(font.name, font.ref)
  page.pushOperators(pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible))
  for (const r of runs) {
    const height = r.h * area.height
    const size = height / (ASCENT + DESCENT)
    const natural = font.widthOfTextAtSize(r.text, size)
    if (!natural || !size) continue
    page.pushOperators(
      setFontAndSize(key, size),
      // Szerokość jak na obrazie, żeby zaznaczenie pokrywało litery
      setCharacterSqueeze(((r.w * area.width) / natural) * 100),
      setTextMatrix(1, 0, 0, 1, area.x + r.x * area.width, area.top - r.y * area.height - ASCENT * size),
      showText(font.encodeText(r.text)),
    )
  }
  page.pushOperators(endText(), popGraphicsState())
}
