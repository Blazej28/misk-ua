/**
 * Długi PDF: AI dostaje tylko pierwsze strony. Wynik zawsze niesie, ile stron przeczytano, żeby ekran mógł to
 * powiedzieć – bez tego przedmiar albo harmonogram rat z dalszych stron ginął bez śladu.
 */
export interface PagesRead {
  /** przeczytane strony (od pierwszej) */
  read: number
  /** wszystkie strony pliku */
  pages: number
}

export const isCut = (c: PagesRead | null | undefined): c is PagesRead => !!c && c.read < c.pages

export async function limitPdfPages(buf: Uint8Array, max: number): Promise<{ bytes: Uint8Array } & PagesRead> {
  const { PDFDocument } = await import('pdf-lib')
  const src = await PDFDocument.load(buf, { ignoreEncryption: true })
  const pages = src.getPageCount()
  if (pages <= max) return { bytes: buf, read: pages, pages }
  const out = await PDFDocument.create()
  const copied = await out.copyPages(
    src,
    Array.from({ length: max }, (_, i) => i),
  )
  copied.forEach(p => out.addPage(p))
  return { bytes: await out.save(), read: max, pages }
}

/** Zdanie dla użytkownika o nieprzeczytanych stronach; null, gdy przeczytano całość. */
export function pagesNote(c: PagesRead | null | undefined, file?: string | null): string | null {
  if (!isCut(c)) return null
  return `Przeczytano strony 1–${c.read} z ${c.pages}${file ? ` pliku ${file}` : ''}. Resztę sprawdź ręcznie.`
}

/** Dopisek do polecenia dla modelu: wie, że nie widzi całości. */
export const pagesPrompt = (c: PagesRead | null | undefined): string =>
  isCut(c) ? `\n\nUwaga: dostajesz tylko strony 1–${c.read} z ${c.pages}. Nie zakładaj, co jest na dalszych.` : ''

/** Zakres na początku istniejącej uwagi. */
export const withPagesNote = (c: PagesRead | null | undefined, note: string | null | undefined): string | null =>
  [pagesNote(c), note].filter(Boolean).join(' ') || null
