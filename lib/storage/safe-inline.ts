/**
 * Które pliki użytkowników wolno pokazać w karcie przeglądarki pod adresem aplikacji (/api/files).
 * Reszta idzie jako plik do pobrania, żeby np. SVG albo HTML z maila nie uruchomił skryptu na koncie osoby, która go otworzyła.
 */

/** Typy, które wolno pokazać w karcie przeglądarki (zdjęcia rastrowe i PDF). SVG nie: może zawierać skrypt. */
const SAFE_INLINE = /^(image\/(png|jpe?g|gif|webp|avif|heic|heif|bmp)|application\/pdf)$/

export function isSafeInlineType(contentType: string): boolean {
  return SAFE_INLINE.test(contentType.split(';')[0].trim().toLowerCase())
}

