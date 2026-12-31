import crypto from 'node:crypto'
import { db } from './server'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Pliki do klientów (zdjęcia, dokumenty, faktury, oferty, protokoły) i od klientów: prywatny bucket,
 * dostęp tylko bezpiecznym linkiem /k/<token> (losowy, z datą ważności, liczony przy otwarciu).
 */
export const COMM_BUCKET = 'invoice-attachments'
export const MAX_COMM_FILE_BYTES = 20 * 1024 * 1024
export const LINK_DAYS = 30

export function newToken(): string {
  return crypto.randomBytes(24).toString('hex')
}

export function safeFileName(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.\-]+/g, '_')
    .replace(/_+/g, '_')
  return (base || 'plik').slice(-120)
}

export async function storeCustomerFile(o: {
  companyId: string
  buffer: ArrayBuffer | Uint8Array
  name: string
  mime: string
  createdBy?: string | null
  days?: number
}): Promise<{ token: string; name: string; mime: string } | { error: string }> {
  const d = db()
  const token = newToken()
  const name = safeFileName(o.name)
  const path = `customer-comm/${o.companyId}/${new Date().toISOString().slice(0, 7)}/${token.slice(0, 16)}-${name}`
  const bytes = o.buffer instanceof Uint8Array ? o.buffer : new Uint8Array(o.buffer)
  if (bytes.byteLength > MAX_COMM_FILE_BYTES) return { error: 'too_large' }
  const up = await d.storage
    .from(COMM_BUCKET)
    .upload(path, bytes, { contentType: o.mime || 'application/octet-stream', upsert: false })
  if (up.error) return { error: up.error.message }
  const expires = new Date(Date.now() + (o.days ?? LINK_DAYS) * 86400_000).toISOString()
  const { error } = await d.from('customer_shared_files').insert({
    token,
    company_id: o.companyId,
    bucket: COMM_BUCKET,
    path,
    file_name: o.name.slice(0, 200),
    mime_type: o.mime || 'application/octet-stream',
    size_bytes: bytes.byteLength,
    expires_at: expires,
    created_by: o.createdBy ?? null,
  })
  if (error) {
    await d.storage.from(COMM_BUCKET).remove([path])
    return { error: safeErrorText(error.message) }
  }
  return { token, name: o.name.slice(0, 200), mime: o.mime || 'application/octet-stream' }
}
