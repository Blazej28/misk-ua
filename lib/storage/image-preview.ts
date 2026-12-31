import { get, head, put } from '@vercel/blob'

/**
 * Lekkie podglądy dużych zdjęć z prywatnego Blob.
 *
 * Oryginał zostaje w pełnej wielkości (przechowywanie jest tanie), ale każde otwarcie pliku przez /api/files
 * kosztuje transfer (Blob Data Transfer + Fast Data Transfer funkcji). Dlatego zdjęcie większe niż PREVIEW_MIN_BYTES
 * pokazujemy jako podgląd: dłuższy bok najwyżej PREVIEW_MAX_SIDE px, WebP (~200–400 KB zamiast kilku MB).
 * Podgląd powstaje przy pierwszym otwarciu (także dla starych plików) i zapisuje się obok oryginału
 * jako `<ścieżka>.podglad.webp`; ten plik nie jest dostępny bezpośrednio, tylko przez `?podglad` na ścieżce oryginału,
 * więc obowiązują te same uprawnienia co do oryginału.
 * Pełny plik oddajemy tylko na wyraźne „Pobierz oryginał” (`?oryginal=1`).
 */
export const PREVIEW_SUFFIX = '.podglad.webp'
export const PREVIEW_MIN_BYTES = 700 * 1024
export const PREVIEW_MAX_SIDE = 2000
const PREVIEW_QUALITY = 78
/** Większych plików nie przetwarzamy w funkcji (pamięć) – idą jak dotąd w oryginale. */
const PREVIEW_MAX_SOURCE_BYTES = 60 * 1024 * 1024

/** Formaty, z których sharp zrobi podgląd (HEIC z iPhone'a bez kodeka HEVC – zostaje oryginał). */
const PREVIEWABLE = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/tiff', 'image/avif'])

export function isPreviewPath(pathname: string): boolean {
  return pathname.endsWith(PREVIEW_SUFFIX)
}

export function previewPathFor(pathname: string): string {
  return pathname + PREVIEW_SUFFIX
}

/** Czy plik o tym typie i rozmiarze pokazujemy jako podgląd zamiast oryginału. */
export function needsPreview(contentType: string, size: number): boolean {
  return PREVIEWABLE.has(contentType.toLowerCase()) && size >= PREVIEW_MIN_BYTES && size <= PREVIEW_MAX_SOURCE_BYTES
}

export interface BlobMeta {
  contentType: string
  size: number
}

/** Typ i rozmiar pliku bez pobierania treści (operacja prosta, bez transferu). */
export async function blobMeta(pathname: string): Promise<BlobMeta | null> {
  try {
    const h = await head(pathname)
    return { contentType: h.contentType || 'application/octet-stream', size: Number(h.size ?? 0) }
  } catch {
    return null
  }
}

/**
 * Podgląd zdjęcia: gotowy z Blob albo zrobiony teraz z oryginału (raz na plik).
 * null, gdy się nie da (uszkodzony plik, nieobsługiwany format) – wtedy oddajemy oryginał.
 */
export async function getOrCreatePreview(pathname: string): Promise<Uint8Array | null> {
  const previewPath = previewPathFor(pathname)
  try {
    const existing = await get(previewPath, { access: 'private' })
    if (existing && existing.statusCode === 200 && existing.stream)
      return new Uint8Array(await new Response(existing.stream).arrayBuffer())
  } catch {
    // brak podglądu – zrobimy go niżej
  }
  try {
    const original = await get(pathname, { access: 'private' })
    if (!original || original.statusCode !== 200 || !original.stream) return null
    const input = Buffer.from(await new Response(original.stream).arrayBuffer())
    const sharp = (await import('sharp')).default
    const out = await sharp(input, { failOn: 'none', limitInputPixels: 268_402_689 })
      .rotate() // obrót wg EXIF (zdjęcia z telefonu)
      .resize({ width: PREVIEW_MAX_SIDE, height: PREVIEW_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: PREVIEW_QUALITY })
      .toBuffer()
    await put(previewPath, out, {
      access: 'private',
      contentType: 'image/webp',
      addRandomSuffix: false,
      allowOverwrite: true,
    }).catch(e => console.error('[files] preview save error:', (e as Error).message))
    return new Uint8Array(out)
  } catch (e) {
    console.error('[files] preview error:', (e as Error).message)
    return null
  }
}
