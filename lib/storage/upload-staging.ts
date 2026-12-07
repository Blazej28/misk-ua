import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, STAGED_FIELDS, STAGING_BUCKET } from './upload-limits'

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

function safeName(name: string) {
  const base = name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_')
  return base.slice(-120) || 'plik'
}

/** Podpisany adres wysyłki pliku do magazynu: <firma>/<losowy>/<nazwa>. */
export async function prepareStagedUpload(companyId: string, fileName: string, size: number) {
  if (!Number.isFinite(size) || size <= 0) return { error: 'Pusty plik' }
  if (size > MAX_UPLOAD_BYTES) return { error: `Plik jest za duży (maks. ${MAX_UPLOAD_MB} MB)` }
  const db = createServiceRoleClient()
  await ensureBucket(db)
  const path = `${companyId}/${crypto.randomUUID()}/${safeName(fileName)}`
  const { data, error } = await db.storage.from(STAGING_BUCKET).createSignedUploadUrl(path)
  if (error || !data) return { error: error?.message ?? 'Nie udało się przygotować wysyłki' }
  return { path: data.path, token: data.token }
}

/**
 * Plik z formularza: zwykłe pole `file` albo plik wysłany wcześniej do magazynu (pola staged*).
 * Plik z magazynu jest pobierany i od razu usuwany z magazynu (dalej trafia tam, gdzie dotąd).
 */
export async function formFile(fd: FormData | null | undefined, companyId: string | null, field = 'file'): Promise<File | null> {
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
  await db.storage.from(STAGING_BUCKET).remove([path]).catch(() => null)
  const name = String(fd?.get(STAGED_FIELDS.name) ?? '') || path.split('/').pop() || 'plik'
  const type = String(fd?.get(STAGED_FIELDS.type) ?? '') || data.type || ''
  return new File([data], name, { type })
}

export class StagedFileError extends Error {}
