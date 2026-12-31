import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, STAGED_FIELDS, STAGING_BUCKET } from './upload-limits'
import { safeFileName } from '@/lib/utils'
import { safeErrorText } from '@/lib/security/safe-error'
import { getSessionSecret } from '@/lib/auth/session-token'

type Db = ReturnType<typeof createServiceRoleClient>

let bucketReady = false

/** Magazyn na pliki w drodze do API (tworzony też migracją; tu na wypadek, gdyby jej jeszcze nie uruchomiono). */
async function ensureBucket(db: Db) {
  if (bucketReady) return
  const { data } = await db.storage.getBucket(STAGING_BUCKET)
  if (!data) {
    const { error } = await db.storage.createBucket(STAGING_BUCKET, { public: false, fileSizeLimit: MAX_UPLOAD_BYTES })
    if (error && !/exists/i.test(error.message)) throw new Error(error.message)
  }
  bucketReady = true
}

/** Znacznik osoby w ścieżce pliku (skrót HMAC – z niego nie da się odczytać id osoby). */
function ownerTag(userId: string): string {
  return crypto.createHmac('sha256', `staging:${getSessionSecret()}`).update(userId).digest('hex').slice(0, 16)
}

/**
 * Czy plik w magazynie wysłała ta osoba (ścieżka <firma>/<losowy>-<znacznik osoby>/<nazwa>).
 * Załączniki maila może dołączyć tylko autor wysyłki (przegląd 15.12, E14).
 */
export function stagedPathOwnedBy(path: string, userId: string): boolean {
  const seg = path.split('/')[1] ?? ''
  return seg.endsWith(`-${ownerTag(userId)}`)
}

/** Podpisany adres wysyłki pliku do magazynu: <firma>/<losowy>-<znacznik osoby>/<nazwa>. */
export async function prepareStagedUpload(companyId: string, fileName: string, size: number, userId?: string) {
  if (!Number.isFinite(size) || size <= 0) return { error: 'Pusty plik' }
  if (size > MAX_UPLOAD_BYTES) return { error: `Plik jest za duży (maks. ${MAX_UPLOAD_MB} MB)` }
  const db = createServiceRoleClient()
  await ensureBucket(db)
  const folder = userId ? `${crypto.randomUUID()}-${ownerTag(userId)}` : crypto.randomUUID()
  const path = `${companyId}/${folder}/${safeFileName(fileName, 'plik')}`
  const { data, error } = await db.storage.from(STAGING_BUCKET).createSignedUploadUrl(path)
  if (error || !data) return { error: safeErrorText(error?.message) || 'Nie udało się przygotować wysyłki' }
  return { path: data.path, token: data.token }
}

/**
 * Plik z formularza: zwykłe pole `file` albo plik wysłany wcześniej do magazynu (pola staged*).
 * Plik z magazynu jest pobierany i od razu usuwany z magazynu (dalej trafia tam, gdzie dotąd).
 */
export async function formFile(
  fd: FormData | null | undefined,
  companyId: string | null,
  field = 'file',
): Promise<File | null> {
  const raw = fd?.get(field)
  if (raw instanceof File && raw.size > 0) return raw
  const path = fd?.get(STAGED_FIELDS.path)
  if (typeof path !== 'string' || !path || !companyId) return null
  if (!path.startsWith(`${companyId}/`) || path.split('/').some(s => s === '..' || s === '.' || s === '')) {
    throw new StagedFileError('Nieprawidłowa ścieżka pliku')
  }
  const db = createServiceRoleClient()
  const { data, error } = await db.storage.from(STAGING_BUCKET).download(path)
  if (error || !data) throw new StagedFileError('Nie znaleziono wysłanego pliku. Dodaj go jeszcze raz.')
  await db.storage
    .from(STAGING_BUCKET)
    .remove([path])
    .catch(() => null)
  const name = String(fd?.get(STAGED_FIELDS.name) ?? '') || path.split('/').pop() || 'plik'
  const type = String(fd?.get(STAGED_FIELDS.type) ?? '') || data.type || ''
  return new File([data], name, { type })
}

export class StagedFileError extends Error {}

/** Tyle dni plik może czekać w magazynie wysyłki; dłużej = wysyłka porzucona (zamknięta karta, błąd zapisu). */
export const STAGED_KEEP_DAYS = 3
/** Starszych porzuconych plików zadanie nie rusza: o ich usunięciu decyduje człowiek. */
const STAGED_PURGE_FROM = '2026-12-31T00:00:00Z'

/** Usuwa porzucone pliki z magazynu wysyłki (audyt T1-05). Pliki zapisane w dokumentach są gdzie indziej. */
export async function purgeStagedUploads(deadline: number): Promise<{ removed: number }> {
  const db = createServiceRoleClient()
  let removed = 0
  while (Date.now() < deadline) {
    const { data, error } = await db.rpc('misk_stale_staged_files', {
      p_from: STAGED_PURGE_FROM,
      p_before: new Date(Date.now() - STAGED_KEEP_DAYS * 86_400_000).toISOString(),
      p_limit: 200,
    })
    if (error) throw new Error(error.message)
    const paths = ((data ?? []) as { name: string }[]).map(r => r.name)
    if (!paths.length) break
    const gone = await db.storage.from(STAGING_BUCKET).remove(paths)
    if (gone.error) throw new Error(gone.error.message)
    removed += paths.length
    if (paths.length < 200) break
  }
  return { removed }
}
