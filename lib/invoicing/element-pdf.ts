'use client'

/**
 * Plik PDF z widocznego elementu strony (faktura, protokół): zrzut w wysokiej rozdzielczości
 * na stronach A4, pobierany od razu jako plik (bez okna drukowania).
 */
export async function downloadElementPdf(el: HTMLElement, fileName: string): Promise<void> {
  const [{ toPng }, { PDFDocument }] = await Promise.all([import('html-to-image'), import('pdf-lib')])
  const dataUrl = await toPng(el, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true })
  const pngBytes = await fetch(dataUrl).then(r => r.arrayBuffer())
  const pdf = await PDFDocument.create()
  const png = await pdf.embedPng(pngBytes)
  // A4 w punktach, margines 24 pt
  const W = 595.28
  const H = 841.89
  const M = 24
  const scale = (W - 2 * M) / png.width
  const pageContent = H - 2 * M
  const fullHeight = png.height * scale
  const pages = Math.max(1, Math.ceil(fullHeight / pageContent - 0.01))
  for (let i = 0; i < pages; i++) {
    const page = pdf.addPage([W, H])
    // Każda strona pokazuje kolejny fragment obrazu (przesunięty w górę), reszta przycięta marginesem
    page.drawImage(png, { x: M, y: H - M - fullHeight + i * pageContent, width: W - 2 * M, height: fullHeight })
    if (pages > 1) {
      // Zakrycie marginesów, żeby fragmenty sąsiednich stron nie wchodziły na margines
      const { rgb } = await import('pdf-lib')
      page.drawRectangle({ x: 0, y: H - M, width: W, height: M, color: rgb(1, 1, 1) })
      page.drawRectangle({ x: 0, y: 0, width: W, height: M, color: rgb(1, 1, 1) })
    }
  }
  const bytes = await pdf.save()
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
