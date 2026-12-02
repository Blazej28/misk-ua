/**
 * Przetargi → „Przygotuj ofertę (AI)”: pliki do ofertowania, które da się pobrać bez logowania i scrapowania:
 * bezpośrednie linki do plików z treści ogłoszenia, PDF ogłoszenia TED i treść ogłoszenia BZP (jako tekst).
 * Pliki trafiają do magazynu jak załączniki „Oferty z zapytania (AI)” (usuwane po odczycie przez AI).
 */
import crypto from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { inquiryMime } from '@/lib/invoicing/offer-ai'

const BUCKET = 'invoice-attachments'
const MAX_BYTES = 20 * 1024 * 1024
const MAX_TOTAL = 30 * 1024 * 1024

export interface FetchedFile {
  path: string
  file_name: string
  mime_type: string
  size: number
}

/** Tylko publiczne adresy http(s) z nazwą domeny (bez IP, localhost i adresów wewnętrznych). */
export function isPublicUrl(raw: string): boolean {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return false
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
  if (u.username || u.password || (u.port && u.port !== '80' && u.port !== '443')) return false
  const h = u.hostname.toLowerCase()
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || h.startsWith('[')) return false
  if (/(^|\.)(localhost|local|internal|lan|home|corp)$/.test(h)) return false
  return true
}

export const safeFileName = (name: string) =>
  name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-100) || 'dokument'

/** Pobiera plik (najwyżej 3 przekierowania, każde sprawdzone), do 20 MB. */
export async function downloadPublic(url: string): Promise<{ bytes: Uint8Array; mime: string; finalUrl: string } | { error: string }> {
  let current = url
  for (let hop = 0; hop < 4; hop++) {
    if (!isPublicUrl(current)) return { error: 'adres niedozwolony' }
    let res: Response
    try {
      res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(25_000), headers: { 'user-agent': 'MojaSuperKsiegowa/1.0 (+https://mojasuperksiegowa.pl)' } })
    } catch (e) {
      return { error: (e as Error).name === 'TimeoutError' ? 'za długo' : 'brak połączenia' }
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) return { error: `HTTP ${res.status}` }
      current = new URL(loc, current).toString()
      continue
    }
    if (!res.ok) return { error: `HTTP ${res.status}` }
    const len = Number(res.headers.get('content-length') ?? 0)
    if (len > MAX_BYTES) return { error: 'ponad 20 MB' }
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > MAX_BYTES) return { error: 'ponad 20 MB' }
    return { bytes: buf, mime: res.headers.get('content-type') ?? '', finalUrl: current }
  }
  return { error: 'za dużo przekierowań' }
}

export async function storeInquiryFile(db: SupabaseClient, companyId: string, name: string, bytes: Uint8Array, mime: string): Promise<FetchedFile | null> {
  const path = `${companyId}/inquiry-uploads/${crypto.randomUUID().slice(0, 8)}/${safeFileName(name)}`
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false })
  return error ? null : { path, file_name: name, mime_type: mime, size: bytes.byteLength }
}

export interface TenderFileSource {
  name: string
  url: string
}

/** Pobiera listę plików; zwraca zapisane i pominięte (z powodem). */
export async function fetchTenderFiles(db: SupabaseClient, companyId: string, sources: TenderFileSource[], usedBytes = 0, maxFiles = 10) {
  const files: FetchedFile[] = []
  const skipped: { name: string; reason: string }[] = []
  let total = usedBytes
  for (const s of sources.slice(0, 8)) {
    if (files.length >= maxFiles) {
      skipped.push({ name: s.name, reason: 'limit 10 plików naraz' })
      continue
    }
    if (/\.(zip|7z|rar)(\?|$)/i.test(s.url)) {
      skipped.push({ name: s.name, reason: 'archiwum ZIP – rozpakuj i dodaj pliki ręcznie' })
      continue
    }
    const got = await downloadPublic(s.url)
    if ('error' in got) {
      skipped.push({ name: s.name, reason: got.error })
      continue
    }
    let name = s.name
    const byExt = inquiryMime(null, name)
    if (byExt && byExt !== 'text/html' && /text\/html/i.test(got.mime)) {
      skipped.push({ name, reason: 'zamiast pliku strona www (pewnie wymaga logowania) – pobierz ręcznie' })
      continue
    }
    const mime = inquiryMime(got.mime, name) ?? byExt
    if (!mime) {
      skipped.push({ name, reason: 'format, którego AI nie czyta (dodaj PDF, .docx albo .xlsx)' })
      continue
    }
    if (mime === 'application/pdf' && !/\.pdf$/i.test(name)) name += '.pdf'
    if (total + got.bytes.byteLength > MAX_TOTAL) {
      skipped.push({ name, reason: 'razem ponad 30 MB' })
      continue
    }
    const stored = await storeInquiryFile(db, companyId, name, got.bytes, mime)
    if (!stored) {
      skipped.push({ name, reason: 'nie udało się zapisać' })
      continue
    }
    total += stored.size
    files.push(stored)
  }
  return { files, skipped }
}
