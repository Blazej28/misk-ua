import { put } from '@vercel/blob'

/**
 * Pliki klientów (dokumenty, załączniki WhatsApp) trzymamy w prywatnym Vercel Blob.
 * Store jest prywatny, więc zapis z access: 'public' kończył się błędem.
 * W bazie zapisujemy adres aplikacji `/api/files/<ścieżka>`, który sprawdza dostęp do firmy
 * i dopiero wtedy oddaje plik. Link nie działa bez zalogowania i nie wycieka poza aplikację.
 */
export const FILES_ROUTE_PREFIX = '/api/files/'

/** Dozwolone ścieżki: documents/<companyId>/... oraz whatsapp/<plik> (bez "..", bez ukośnika na początku). */
const SAFE_PATH = /^(documents\/[A-Za-z0-9_-]+\/[A-Za-z0-9._\/-]+|whatsapp\/[A-Za-z0-9._-]+)$/

export function isSafeBlobPath(pathname: string): boolean {
  return SAFE_PATH.test(pathname) && !pathname.split('/').some(seg => seg === '..' || seg === '.' || seg === '')
}

export function fileRouteUrl(pathname: string): string {
  return FILES_ROUTE_PREFIX + pathname
}

/** Firma z ścieżki dokumentu (documents/<companyId>/...), w pozostałych przypadkach null. */
export function companyIdFromDocumentPath(pathname: string): string | null {
  const m = /^documents\/([A-Za-z0-9_-]+)\//.exec(pathname)
  return m ? m[1] : null
}

export async function putPrivateFile(pathname: string, body: Blob | ArrayBuffer | Buffer | File, contentType: string) {
  if (!isSafeBlobPath(pathname)) throw new Error('Nieprawidłowa ścieżka pliku')
  const blob = await put(pathname, body as never, {
    access: 'private',
    contentType,
    addRandomSuffix: false,
  })
  return { pathname: blob.pathname, blobUrl: blob.url, url: fileRouteUrl(blob.pathname) }
}
