/** Adresy plików z prywatnego Blob – bez zależności serwerowych, do użycia także w komponentach klienta. */
export const FILES_ROUTE_PREFIX = '/api/files/'

/** Adres pełnego pliku (przycisk „Pobierz oryginał”); duże zdjęcia bez tego otwierają się jako lekki podgląd. */
export function originalFileUrl(url: string): string {
  if (!url.startsWith(FILES_ROUTE_PREFIX)) return url
  return url + (url.includes('?') ? '&' : '?') + 'oryginal=1'
}
