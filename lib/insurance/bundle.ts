import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

/**
 * Jeden PDF: polisa + potwierdzenie płatności (np. do umowy o wykonawstwo).
 * PDF-y są doklejane strona po stronie, zdjęcia JPG/PNG trafiają na osobną stronę A4.
 */
export interface BundlePart {
  label: string
  bytes: Uint8Array
  mime: string
}

const A4: [number, number] = [595.28, 841.89]

/** Polskie znaki poza WinAnsi (czcionka standardowa) zamieniamy na łacińskie odpowiedniki. */
export function ascii(s: string) {
  const map: Record<string, string> = {
    ą: 'a',
    ć: 'c',
    ę: 'e',
    ł: 'l',
    ń: 'n',
    ó: 'o',
    ś: 's',
    ź: 'z',
    ż: 'z',
    Ą: 'A',
    Ć: 'C',
    Ę: 'E',
    Ł: 'L',
    Ń: 'N',
    Ó: 'O',
    Ś: 'S',
    Ź: 'Z',
    Ż: 'Z',
  }
  return s.replace(/[^\x20-\x7E]/g, c => map[c] ?? '')
}

export async function buildPolicyBundle(parts: BundlePart[]): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  const font = await out.embedFont(StandardFonts.Helvetica)
  const note = (text: string) => {
    const page = out.addPage(A4)
    page.drawText(ascii(text), {
      x: 40,
      y: A4[1] - 60,
      size: 12,
      font,
      color: rgb(0.2, 0.2, 0.2),
      maxWidth: A4[0] - 80,
    })
  }
  for (const part of parts) {
    try {
      if (part.mime === 'application/pdf') {
        const src = await PDFDocument.load(part.bytes, { ignoreEncryption: true })
        const pages = await out.copyPages(src, src.getPageIndices())
        pages.forEach(p => out.addPage(p))
      } else if (part.mime === 'image/jpeg' || part.mime === 'image/png') {
        const img = part.mime === 'image/png' ? await out.embedPng(part.bytes) : await out.embedJpg(part.bytes)
        const page = out.addPage(A4)
        const scale = Math.min((A4[0] - 60) / img.width, (A4[1] - 60) / img.height, 1)
        const w = img.width * scale
        const h = img.height * scale
        page.drawImage(img, { x: (A4[0] - w) / 2, y: (A4[1] - h) / 2, width: w, height: h })
      } else {
        note(`${part.label}: tego formatu nie da sie dolaczyc do PDF. Pobierz plik osobno w aplikacji.`)
      }
    } catch {
      note(`${part.label}: nie udalo sie dolaczyc pliku. Pobierz go osobno w aplikacji.`)
    }
  }
  if (out.getPageCount() === 0) note('Brak plikow do polaczenia.')
  return out.save()
}
