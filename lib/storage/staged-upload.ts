'use client'

import { browserSupabase } from '@/lib/supabase/lazy-client'
import { DIRECT_UPLOAD_BYTES, MAX_UPLOAD_BYTES, MAX_UPLOAD_MB, STAGED_FIELDS, STAGING_BUCKET } from './upload-limits'

export const tooBigMessage = (name: string) => `${name}: файл завеликий (макс. ${MAX_UPLOAD_MB} МБ)`

/**
 * Komunikaty od razu w języku wersji (zawierają nazwę pliku, więc słownik ich nie przetłumaczy).
 * Dodaje plik do formularza wysyłanego do API.
 * Mały plik idzie w formularzu jak dotąd; większy niż 4 MB najpierw prosto do magazynu
 * (podpisany adres z /api/uploads/prepare), a w formularzu jest tylko jego ścieżka.
 */
export async function appendUploadFile(fd: FormData, companyId: string, file: File, field = 'file') {
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(tooBigMessage(file.name))
  if (file.size <= DIRECT_UPLOAD_BYTES) {
    fd.append(field, file)
    return
  }
  const res = await fetch('/api/uploads/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ company_id: companyId, file_name: file.name, size: file.size }),
  })
  const prep = (await res.json().catch(() => ({}))) as { path?: string; token?: string; error?: string }
  if (!res.ok || !prep.path || !prep.token) throw new Error(prep.error || `${file.name}: не вдалося підготувати надсилання файлу`)
  const { error } = await (await browserSupabase())
    .storage.from(STAGING_BUCKET)
    .uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type || 'application/octet-stream' })
  if (error) throw new Error(`${file.name}: не вдалося надіслати файл (${error.message})`)
  fd.append(STAGED_FIELDS.path, prep.path)
  fd.append(STAGED_FIELDS.name, file.name)
  fd.append(STAGED_FIELDS.type, file.type)
}
