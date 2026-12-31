import { del, put } from '@vercel/blob'

/**
 * Pliki klientów (dokumenty, załączniki WhatsApp) trzymamy w prywatnym Vercel Blob.
 * Store jest prywatny, więc zapis z access: 'public' kończył się błędem.
 * W bazie zapisujemy adres aplikacji `/api/files/<ścieżka>`, który sprawdza dostęp do firmy
 * i dopiero wtedy oddaje plik. Link nie działa bez zalogowania i nie wycieka poza aplikację.
 */
import { FILES_ROUTE_PREFIX } from '@/lib/storage/file-url'
export { FILES_ROUTE_PREFIX, originalFileUrl } from '@/lib/storage/file-url'

/**
 * Dozwolone ścieżki (bez "..", bez ukośnika na początku):
 * - documents/<companyId>/...
 * - whatsapp/<plik>
 * - messages/<companyId>/<threadId>/<plik> – załączniki wiadomości, widoczne tylko dla uczestników rozmowy
 * - personal/<userId>/<plik> – dokumenty konta prywatnego (PIT-11, UPO), widoczne tylko dla właściciela
 */
const SAFE_PATH =
  /^(documents\/[A-Za-z0-9_-]+\/[A-Za-z0-9._\/-]+|whatsapp\/[A-Za-z0-9._-]+|messages\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}\/[A-Za-z0-9._-]+|personal\/[A-Za-z0-9_-]+\/[A-Za-z0-9._-]+)$/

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

/** Właściciel pliku konta prywatnego (personal/<userId>/...), w pozostałych przypadkach null. */
export function personalOwnerFromPath(pathname: string): string | null {
  const m = /^personal\/([A-Za-z0-9_-]+)\/[A-Za-z0-9._-]+$/.exec(pathname)
  return m ? m[1] : null
}

/** Firma i rozmowa z ścieżki załącznika wiadomości, w pozostałych przypadkach null. */
export function messagePathInfo(pathname: string): { companyId: string; threadId: string } | null {
  const m = /^messages\/([A-Za-z0-9_-]+)\/([0-9a-f-]{36})\/[A-Za-z0-9._-]+$/.exec(pathname)
  return m ? { companyId: m[1], threadId: m[2] } : null
}

export async function putPrivateFile(pathname: string, body: Blob | ArrayBuffer | Buffer | File, contentType: string) {
  if (!isSafeBlobPath(pathname)) throw new Error('Nieprawidłowa ścieżka pliku')
  const blob = await put(pathname, body as never, {
    access: 'private',
    contentType,
    addRandomSuffix: false,
  })
  await registerCompanyFile(blob.pathname, body, contentType)
  return { pathname: blob.pathname, blobUrl: blob.url, url: fileRouteUrl(blob.pathname) }
}

/** Rozmiar pliku firmy w rejestrze `company_files` (zajęte miejsce i licznik zdjęć). Błąd nie przerywa zapisu pliku. */
async function registerCompanyFile(path: string, body: Blob | ArrayBuffer | Buffer | File, mime: string) {
  const company_id = companyIdFromDocumentPath(path)
  if (!company_id) return
  try {
    const { createServiceRoleClient } = await import('@/lib/supabase/server')
    const { error } = await createServiceRoleClient()
      .from('company_files')
      .upsert({ path, company_id, bytes: body instanceof Blob ? body.size : body.byteLength, mime_type: mime || null })
    if (error) console.error('[private-blob] rejestr plików:', error.message)
  } catch (e) {
    console.error('[private-blob] rejestr plików:', (e as Error).message)
  }
}

/** Usuwa pliki z magazynu i z rejestru zajętego miejsca. */
export async function deletePrivateFiles(paths: string[]) {
  if (!paths.length) return
  await del(paths)
  try {
    const { createServiceRoleClient } = await import('@/lib/supabase/server')
    const { error } = await createServiceRoleClient().from('company_files').delete().in('path', paths)
    if (error) console.error('[private-blob] rejestr plików:', error.message)
  } catch (e) {
    console.error('[private-blob] rejestr plików:', (e as Error).message)
  }
}
