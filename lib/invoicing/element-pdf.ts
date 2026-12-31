'use client'

import type { PDFDocument as PdfDoc, PDFFont } from 'pdf-lib'
import { collectTextRuns, drawTextLayer, loadTextLayerFont, type TextRun } from './pdf-text-layer'

/**
 * Miejsca, w których wolno przeciąć stronę (w pikselach od góry elementu): granice wierszy tabel
 * i bloków oznaczonych `data-pdf-block` – żeby nie ciąć pozycji ani ramek w połowie.
 */
export function pageBreakCandidates(el: HTMLElement): number[] {
  const top = el.getBoundingClientRect().top
  const ys = new Set<number>()
  el.querySelectorAll<HTMLElement>('tr, [data-pdf-block]').forEach(n => {
    const r = n.getBoundingClientRect()
    ys.add(Math.round(r.top - top))
    ys.add(Math.round(r.bottom - top))
  })
  return [...ys].filter(y => y > 0).sort((a, b) => a - b)
}

/**
 * Podział na strony: każda strona kończy się na ostatniej dozwolonej granicy, która się mieści.
 * Gdy żadna się nie mieści (bardzo wysoki blok), cięcie na pełnej wysokości strony.
 * Zwraca pary [od, do] w pikselach.
 */
export function planPages(total: number, pageHeight: number, candidates: number[]): [number, number][] {
  const pages: [number, number][] = []
  let start = 0
  // Tolerancja zaokrągleń: zawartość wystająca o 1–2 px nie robi nowej strony
  while (start < total - 2) {
    const limit = start + pageHeight
    if (limit >= total - 2) {
      pages.push([start, total])
      break
    }
    // Granica nie może być za blisko początku strony (min. 30% strony), żeby nie robić pustych kartek
    const fit = candidates.filter(y => y > start + pageHeight * 0.3 && y <= limit)
    const end = fit.length ? fit[fit.length - 1] : limit
    pages.push([start, end])
    start = end
  }
  return pages.length ? pages : [[0, total]]
}

const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()))

/**
 * Czeka, aż dokument jest narysowany do końca: czcionki, obrazki (logo) i elementy rysowane
 * po chwili (kody QR oznaczone `data-render-pending`). Bez tego PDF pobrany od razu po otwarciu
 * (np. „Pobierz PDF” z listy faktur) mógł wyjść bez logo albo kodów QR. Najwyżej `timeoutMs`.
 */
export async function waitForRender(el: HTMLElement, timeoutMs = 4000): Promise<void> {
  const end = Date.now() + timeoutMs
  if (typeof document !== 'undefined' && document.fonts?.ready)
    await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, timeoutMs))])
  while (Date.now() < end) {
    const imgsPending = [...el.querySelectorAll('img')].some(img => !img.complete)
    if (!imgsPending && !el.querySelector('[data-render-pending]')) break
    await new Promise(r => setTimeout(r, 50))
  }
  await nextFrame()
}

/**
 * Faktura (.invoice-sheet) do PDF zawsze w szerokości kartki A4 (210 mm), także na telefonie
 * i w wąskim oknie: ten sam układ co w podglądzie na komputerze i na wydruku. Zwraca funkcję przywracającą.
 */
export function fixA4Width(el: HTMLElement): () => void {
  if (!el.matches('.invoice-sheet') && !el.querySelector('.invoice-sheet')) return () => {}
  const prev = { width: el.style.width, minWidth: el.style.minWidth, maxWidth: el.style.maxWidth }
  el.style.width = '210mm'
  el.style.minWidth = '210mm'
  el.style.maxWidth = '210mm'
  return () => {
    el.style.width = prev.width
    el.style.minWidth = prev.minWidth
    el.style.maxWidth = prev.maxWidth
  }
}

/** Przyciski edycji na podglądzie (`data-print-hide`, np. szkic faktury edytowany na żywo) nie trafiają do PDF. */
const keepInPdf = (n: HTMLElement) => !(typeof n.hasAttribute === 'function' && n.hasAttribute('data-print-hide'))

/** Czcionka warstwy tekstowej. Gdy się nie wczyta, PDF powstaje jak dawniej, tylko bez zaznaczania tekstu. */
async function textLayerFont(pdf: PdfDoc): Promise<PDFFont | null> {
  try {
    const [{ default: fontkit }, bytes] = await Promise.all([import('@pdf-lib/fontkit'), loadTextLayerFont()])
    pdf.registerFontkit(fontkit)
    return await pdf.embedFont(bytes, { subset: true })
  } catch (e) {
    console.warn('[pdf] bez warstwy tekstowej:', (e as Error).message)
    return null
  }
}

/**
 * Plik PDF z widocznego elementu strony (faktura, protokół): zrzut w wysokiej rozdzielczości
 * z niewidocznym tekstem do zaznaczania i kopiowania (pdf-text-layer.ts), na stronach A4, pobierany od razu jako plik (bez okna drukowania).
 * Strony dzielone są między wierszami i blokami (planPages), nie w połowie pozycji.
 */
export async function downloadElementPdf(el: HTMLElement, fileName: string): Promise<void> {
  const [{ toPng }, { PDFDocument, rgb }] = await Promise.all([import('html-to-image'), import('pdf-lib')])
  // Dokument już podzielony na kartki A4 (components/print/a4-pages.tsx, np. faktura): każda kartka = strona PDF,
  // dokładnie tak jak w podglądzie (te same granice stron, nagłówek tabeli, stopka i numer strony)
  if (el.querySelector('[data-a4-page]')) {
    await nextFrame()
    await nextFrame()
    await waitForRender(el)
    const sheets = [...el.querySelectorAll<HTMLElement>('[data-a4-page]')]
    const pdf = await PDFDocument.create()
    const font = await textLayerFont(pdf)
    for (const sheet of sheets) {
      const runs = collectTextRuns(sheet)
      const dataUrl = await toPng(sheet, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: true,
        filter: keepInPdf,
        style: { margin: '0', boxShadow: 'none' },
      })
      const png = await pdf.embedPng(await fetch(dataUrl).then(r => r.arrayBuffer()))
      const page = pdf.addPage([595.28, 841.89])
      page.drawImage(png, { x: 0, y: 0, width: 595.28, height: 841.89 })
      if (font) await drawTextLayer(page, font, runs, { x: 0, top: 841.89, width: 595.28, height: 841.89 })
    }
    saveBlob(await pdf.save(), fileName)
    return
  }
  const restore = fixA4Width(el)
  let cssHeight: number
  let candidates: number[]
  let dataUrl: string
  let runs: TextRun[]
  try {
    // Dwie klatki: faktura sprawdza po zmianie szerokości, czy zmieści się na jednej stronie (ściśnięcie)
    await nextFrame()
    await nextFrame()
    await waitForRender(el)
    cssHeight = el.offsetHeight || 1
    candidates = pageBreakCandidates(el)
    runs = collectTextRuns(el)
    // margin: 0 – bez tego html-to-image przenosi do obrazu margines wyśrodkowania (mx-auto) i kartka ucieka w prawo
    dataUrl = await toPng(el, {
      pixelRatio: 3,
      backgroundColor: '#ffffff',
      cacheBust: true,
      filter: keepInPdf,
      style: { margin: '0' },
    })
  } finally {
    restore()
  }
  const pngBytes = await fetch(dataUrl).then(r => r.arrayBuffer())
  const pdf = await PDFDocument.create()
  const font = await textLayerFont(pdf)
  const png = await pdf.embedPng(pngBytes)
  // A4 w punktach, margines 24 pt
  const W = 595.28
  const H = 841.89
  const M = 24
  const scale = (W - 2 * M) / png.width
  const fullHeight = png.height * scale
  // Punkty PDF na piksel CSS elementu
  const ptPerPx = fullHeight / cssHeight
  const pageContentPx = (H - 2 * M) / ptPerPx
  const plan = planPages(cssHeight, pageContentPx, candidates)
  for (const [from, to] of plan) {
    const page = pdf.addPage([W, H])
    // Strona pokazuje fragment obrazu od „from” do „to”, reszta zakryta bielą
    page.drawImage(png, { x: M, y: H - M - fullHeight + from * ptPerPx, width: W - 2 * M, height: fullHeight })
    if (plan.length > 1) {
      const sliceBottom = H - M - (to - from) * ptPerPx
      page.drawRectangle({ x: 0, y: H - M, width: W, height: M, color: rgb(1, 1, 1) })
      page.drawRectangle({ x: 0, y: 0, width: W, height: sliceBottom, color: rgb(1, 1, 1) })
    }
    if (font) {
      // Tylko tekst z tej strony: reszta obrazu jest zakryta bielą
      const middle = (r: TextRun) => (r.y + r.h / 2) * cssHeight
      await drawTextLayer(
        page,
        font,
        runs.filter(r => middle(r) >= from && middle(r) < to),
        { x: M, top: H - M + from * ptPerPx, width: W - 2 * M, height: fullHeight },
      )
    }
  }
  saveBlob(await pdf.save(), fileName)
}

function saveBlob(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
