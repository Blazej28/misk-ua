/**
 * Tekst z PDF (warstwa tekstowa), także z plików zabezpieczonych bez hasła do otwarcia.
 * Banki (np. PKO BP „Historia rachunku”) szyfrują PDF tylko hasłem właściciela (blokada edycji):
 * plik otwiera się bez hasła, ale AI i pdf-lib widzą w nim zaszyfrowane, „puste” strony.
 * pdf.js (przez unpdf) odszyfrowuje taki plik pustym hasłem.
 */

export interface PdfItem {
  s: string
  x: number
  y: number
}

export interface PdfText {
  pages: PdfItem[][]
  /** Liczba stron w pliku (może być większa niż liczba odczytanych stron, gdy przekroczono maxPages) */
  numPages?: number
}

export class PdfPasswordError extends Error {
  constructor() {
    super('PDF wymaga hasła do otwarcia')
  }
}

/** Czy PDF jest zaszyfrowany (choćby tylko hasłem właściciela). */
export function isEncryptedPdf(buf: Uint8Array): boolean {
  const tail = new TextDecoder('latin1').decode(buf.subarray(Math.max(0, buf.length - 4096)))
  if (/\/Encrypt\b/.test(tail)) return true
  return /\/Encrypt\b/.test(new TextDecoder('latin1').decode(buf))
}

/** Elementy tekstu z pozycjami (x od lewej, y od dołu strony). Rzuca PdfPasswordError, gdy potrzebne jest hasło. */
export async function readPdfText(buf: Uint8Array, maxPages = 60): Promise<PdfText> {
  const { getDocumentProxy } = await import('unpdf')
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>>
  try {
    // Kopia: pdf.js przejmuje bufor
    pdf = await getDocumentProxy(new Uint8Array(buf), { password: '' })
  } catch (e) {
    if ((e as { name?: string })?.name === 'PasswordException') throw new PdfPasswordError()
    throw e
  }
  const pages: PdfItem[][] = []
  try {
    for (let n = 1; n <= Math.min(pdf.numPages, maxPages); n++) {
      const page = await pdf.getPage(n)
      const content = await page.getTextContent()
      const items: PdfItem[] = []
      for (const it of content.items as { str?: string; transform?: number[] }[]) {
        const s = (it.str ?? '').trim()
        if (!s || !it.transform) continue
        items.push({ s, x: Math.round(it.transform[4]), y: Math.round(it.transform[5]) })
      }
      pages.push(items)
    }
  } finally {
    await pdf.destroy().catch(() => null)
  }
  return { pages, numPages: pdf.numPages }
}

/** Strona jako zwykły tekst: wiersze od góry, elementy w wierszu od lewej. */
export function pageToLines(items: PdfItem[]): string[] {
  const rows = new Map<number, PdfItem[]>()
  for (const it of items) {
    const key = [...rows.keys()].find(k => Math.abs(k - it.y) <= 2) ?? it.y
    rows.set(key, [...(rows.get(key) ?? []), it])
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, r]) =>
      r
        .sort((a, b) => a.x - b.x)
        .map(i => i.s)
        .join('  '),
    )
}

/** Cały tekst PDF (strony rozdzielone pustą linią) albo null, gdy nie ma warstwy tekstowej. */
export async function pdfPlainText(buf: Uint8Array, maxPages = 60): Promise<string | null> {
  const { pages } = await readPdfText(buf, maxPages)
  const text = pages
    .map(p => pageToLines(p).join('\n'))
    .join('\n\n')
    .trim()
  return text.length > 20 ? text : null
}
