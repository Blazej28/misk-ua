import {
  PDFDocument,
  concatTransformationMatrix,
  drawObject,
  popGraphicsState,
  pushGraphicsState,
} from '@cantoo/pdf-lib'

/**
 * Położenie obrazu na stronie we współrzędnych widoku (tak jak strona wygląda na ekranie, z uwzględnieniem obrotu),
 * jako ułamki szerokości/wysokości strony liczone od lewego górnego rogu.
 */
export interface Placement {
  stampId: string
  page: number // od 0
  x: number
  y: number
  w: number
  h: number
}

export const MAX_PLACEMENTS = 40

/** Sprawdza i normalizuje dane z przeglądarki (wszystko w zakresie strony). */
export function parsePlacements(raw: unknown, pageCount?: number): Placement[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PLACEMENTS) return null
  const out: Placement[] = []
  for (const r of raw as Record<string, unknown>[]) {
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN)
    const p = { stampId: String(r?.stampId ?? ''), page: n(r?.page), x: n(r?.x), y: n(r?.y), w: n(r?.w), h: n(r?.h) }
    if (!/^[0-9a-f-]{36}$/.test(p.stampId)) return null
    if (!Number.isInteger(p.page) || p.page < 0 || (pageCount !== undefined && p.page >= pageCount)) return null
    if (!(p.w > 0.005 && p.h > 0.005 && p.w <= 1 && p.h <= 1)) return null
    if (!(p.x >= -0.001 && p.y >= -0.001 && p.x + p.w <= 1.001 && p.y + p.h <= 1.001)) return null
    out.push(p)
  }
  return out
}

type Box = { x: number; y: number; width: number; height: number }

/**
 * Punkt widoku (vx, vy ∈ [0,1], od lewego górnego rogu ekranu) → punkt PDF (od lewego dolnego rogu strony),
 * dla strony obróconej o `rotation` stopni (0/90/180/270, zgodnie z ruchem wskazówek zegara, jak /Rotate).
 */
export function viewToPdf(vx: number, vy: number, box: Box, rotation: number): [number, number] {
  const { x: x0, y: y0, width: W, height: H } = box
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return [x0 + vy * W, y0 + vx * H]
    case 180:
      return [x0 + (1 - vx) * W, y0 + vy * H]
    case 270:
      return [x0 + (1 - vy) * W, y0 + (1 - vx) * H]
    default:
      return [x0 + vx * W, y0 + (1 - vy) * H]
  }
}

/** Macierz cm [a b c d e f] rysująca obraz (kwadrat jednostkowy) w prostokącie widoku – obraz zawsze prosto na ekranie. */
export function placementMatrix(p: Pick<Placement, 'x' | 'y' | 'w' | 'h'>, box: Box, rotation: number) {
  const o = viewToPdf(p.x, p.y + p.h, box, rotation)
  const right = viewToPdf(p.x + p.w, p.y + p.h, box, rotation)
  const top = viewToPdf(p.x, p.y, box, rotation)
  return [right[0] - o[0], right[1] - o[1], top[0] - o[0], top[1] - o[1], o[0], o[1]] as const
}

/**
 * Wstawia obrazy PNG (pieczątki, podpisy) na strony PDF. Zwraca nowy plik; oryginał zostaje bez zmian.
 * Rzuca błąd 'encrypted' dla PDF zabezpieczonego hasłem.
 */
export async function stampPdf(
  pdfBytes: Uint8Array,
  placements: Placement[],
  images: Map<string, Uint8Array>,
): Promise<Uint8Array> {
  const doc = await loadPdf(pdfBytes)
  const pages = doc.getPages()
  const embedded = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>()
  for (const p of placements) {
    const page = pages[p.page]
    if (!page) throw new Error('page')
    let img = embedded.get(p.stampId)
    if (!img) {
      const bytes = images.get(p.stampId)
      if (!bytes) throw new Error('image')
      img = await doc.embedPng(bytes)
      embedded.set(p.stampId, img)
    }
    const name = page.node.newXObject('MiskStamp', img.ref)
    const [a, b, c, d, e, f] = placementMatrix(p, page.getCropBox(), page.getRotation().angle)
    page.pushOperators(
      pushGraphicsState(),
      concatTransformationMatrix(a, b, c, d, e, f),
      drawObject(name),
      popGraphicsState(),
    )
  }
  doc.setModificationDate(new Date())
  return doc.save({ useObjectStreams: false })
}

/**
 * Wczytuje PDF. Pliki z programów do faktur (np. wFirma) bywają „zabezpieczone” bez hasła do otwarcia
 * (tylko ograniczenia drukowania/edycji) – takie odszyfrowujemy pustym hasłem i zapisujemy już bez zabezpieczenia.
 * Rzuca 'encrypted' (potrzebne hasło do otwarcia) albo 'invalid' (uszkodzony plik).
 */
export async function loadPdf(bytes: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false })
  } catch (e) {
    if (!/encrypt/i.test((e as Error).message)) throw new Error('invalid')
  }
  try {
    return await PDFDocument.load(bytes, { updateMetadata: false, password: '' })
  } catch {
    throw new Error('encrypted')
  }
}

/** Wymiary PNG z nagłówka IHDR (bez dekodowania); null = to nie PNG. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (bytes.length < 24 || sig.some((b, i) => bytes[i] !== b)) return null
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = dv.getUint32(16)
  const height = dv.getUint32(20)
  if (!width || !height || width > 8000 || height > 8000) return null
  return { width, height }
}

export const isPdf = (bytes: Uint8Array) => {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 1024))
  return head.includes('%PDF-')
}
