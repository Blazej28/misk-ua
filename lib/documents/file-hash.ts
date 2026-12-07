import crypto from 'node:crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Odcisk pliku (SHA-256 zawartości) – ten sam plik wysłany drugi raz (WhatsApp, e-mail, „Dodaj dokument”)
 * nie tworzy drugiego dokumentu w firmie. Kolumna documents.file_sha256 (skrypt 170).
 */
export function fileSha256(bytes: Uint8Array | ArrayBuffer): string {
  return crypto.createHash('sha256').update(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)).digest('hex')
}

export interface SameFileDoc {
  id: string
  file_name: string | null
  document_type: string | null
  created_at: string
  source: string | null
  uploaded_by: string | null
}

/**
 * Dokument firmy z tym samym plikiem (najstarszy). Null, gdy go nie ma albo baza nie ma jeszcze kolumny
 * file_sha256 (wtedy działa jak dotąd, bez sprawdzania).
 */
export async function findSameFile(companyId: string, sha256: string): Promise<SameFileDoc | null> {
  if (!companyId || !/^[0-9a-f]{64}$/.test(sha256)) return null
  const { data, error } = await createServiceRoleClient()
    .from('documents')
    .select('id, file_name, document_type, created_at, source, uploaded_by')
    .eq('company_id', companyId)
    .eq('file_sha256', sha256)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) {
    if (!/file_sha256/.test(error.message)) console.error('[documents/file-hash]', error.message)
    return null
  }
  return (data as SameFileDoc | null) ?? null
}

/** Zapisuje odcisk przy dokumencie (bez błędu, gdy kolumny jeszcze nie ma). */
export async function setFileSha256(documentId: string, sha256: string): Promise<void> {
  const { error } = await createServiceRoleClient().from('documents').update({ file_sha256: sha256 }).eq('id', documentId)
  if (error && !/file_sha256/.test(error.message)) console.error('[documents/file-hash] zapis:', error.message)
}

export const plDateTime = (iso: string) =>
  new Date(iso).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
