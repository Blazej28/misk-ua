import crypto from 'crypto'
import { db } from './server'
import { T } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Zdjęcia kompletów opon: PRYWATNY magazyn Supabase Storage „tire-photos” (bez publicznych adresów).
 * Podgląd tylko przez /api/przechowalnia/photos/<id>, który sprawdza dostęp do firmy.
 */
export const PHOTO_BUCKET = 'tire-photos'
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024
export const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heic',
}

let ready = false
export async function ensureBucket() {
  if (ready) return
  const d = db()
  const { data } = await d.storage.getBucket(PHOTO_BUCKET)
  if (!data) {
    const { error } = await d.storage.createBucket(PHOTO_BUCKET, { public: false, fileSizeLimit: MAX_PHOTO_BYTES })
    if (error && !/exists/i.test(error.message)) throw new Error(error.message)
  }
  ready = true
}

export async function savePhoto(
  companyId: string,
  setId: string,
  file: File,
  userId: string,
): Promise<{ id: string } | { error: string }> {
  const mime = (file.type || '').toLowerCase()
  if (!EXT[mime]) return { error: T.err.photoType }
  if (file.size > MAX_PHOTO_BYTES) return { error: T.card.photoTooBig }
  await ensureBucket()
  const id = crypto.randomUUID()
  const path = `${companyId.replace(/[^\w-]/g, '_')}/${setId}/${id}.${EXT[mime]}`
  const { error } = await db()
    .storage.from(PHOTO_BUCKET)
    .upload(path, new Uint8Array(await file.arrayBuffer()), { contentType: mime, upsert: false })
  if (error) return { error: safeErrorText(error.message) }
  const { data, error: e2 } = await db()
    .from('tire_set_photos')
    .insert({
      id,
      company_id: companyId,
      set_id: setId,
      storage_path: path,
      mime_type: mime,
      bytes: file.size,
      created_by: userId,
    })
    .select('id')
    .single()
  if (e2) {
    await db().storage.from(PHOTO_BUCKET).remove([path])
    return { error: safeErrorText(e2.message) }
  }
  return { id: data.id }
}

export async function photoRow(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db()
    .from('tire_set_photos')
    .select('id, company_id, set_id, storage_path, mime_type')
    .eq('id', id)
    .maybeSingle()
  return data
}

export async function readPhoto(path: string): Promise<ArrayBuffer | null> {
  const { data, error } = await db().storage.from(PHOTO_BUCKET).download(path)
  if (error || !data) return null
  return data.arrayBuffer()
}

export async function deletePhoto(companyId: string, id: string): Promise<{ ok: true } | { error: string }> {
  const row = await photoRow(id)
  if (!row || row.company_id !== companyId) return { error: T.err.notFound }
  await db().storage.from(PHOTO_BUCKET).remove([row.storage_path])
  await db().from('tire_set_photos').delete().eq('id', id)
  return { ok: true }
}
