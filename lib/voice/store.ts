import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { VOICE_RETENTION_DAYS, type VoiceFinding, type VoiceIntent } from './voice-core'
import { safeErrorText } from '@/lib/security/safe-error'

/**
 * Nagrania głosowe (WhatsApp i panel) – zasady przechowywania:
 * - plik w PRYWATNYM magazynie Supabase Storage `voice-messages` (bez publicznych adresów),
 *   odsłuch tylko przez /api/voice/messages/<id>/audio, który sprawdza dostęp (autor nagrania,
 *   a po przekazaniu księgowej – księgowa i właściciel/administrator tej firmy),
 * - wiersz w tabeli voice_messages (RLS bez praw dla anon/authenticated – dostęp wyłącznie przez serwer),
 * - plik usuwany po VOICE_RETENTION_DAYS dniach (cron dzienny); transkrypcja zostaje w historii rozmowy,
 * - autor może usunąć nagranie wcześniej (strona „Wiadomości głosowe”).
 * Kod działa także bez migracji (np. baza bez tabeli): wtedy nagranie nie jest zapisywane, a transkrypcja działa.
 */

export const VOICE_BUCKET = 'voice-messages'
type Db = ReturnType<typeof createServiceRoleClient>

let bucketReady = false
async function ensureBucket(db: Db) {
  if (bucketReady) return
  const { data } = await db.storage.getBucket(VOICE_BUCKET)
  if (!data) {
    const { error } = await db.storage.createBucket(VOICE_BUCKET, { public: false, fileSizeLimit: 16 * 1024 * 1024 })
    if (error && !/exists/i.test(error.message)) throw new Error(error.message)
  }
  bucketReady = true
}

const EXT: Record<string, string> = {
  'audio/ogg': 'ogg',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
  'audio/amr': 'amr',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
}
export const baseMime = (m: string | null | undefined) => (m ?? '').split(';')[0].trim().toLowerCase() || 'audio/ogg'
export const isAudioMime = (m: string | null | undefined) =>
  /^audio\//.test(baseMime(m)) || baseMime(m) === 'video/webm'

export interface VoiceRow {
  id: string
  company_id: string | null
  user_id: string | null
  source: 'whatsapp' | 'panel'
  phone: string | null
  whatsapp_message_id: string | null
  storage_path: string | null
  mime_type: string
  bytes: number
  language: string
  transcript: string | null
  status: 'transcribed' | 'failed' | 'awaiting_confirmation' | 'confirmed' | 'cancelled'
  intent: string | null
  findings: VoiceFinding[]
  candidate_company_ids: string[] | null
  forwarded_at: string | null
  forwarded_by: string | null
  forwarded_thread_id: string | null
  expires_at: string
  audio_deleted_at: string | null
  created_at: string
}

/** Zapis nagrania i transkrypcji. Zwraca id albo null (np. brak tabeli – wtedy działamy bez zapisu). */
export async function saveVoiceRecording(opts: {
  /** Stały numer (nagranie z trybu offline wysłane drugi raz trafia w ten sam wiersz) */
  id?: string
  buffer: ArrayBuffer
  mimeType: string
  source: 'whatsapp' | 'panel'
  language: string
  transcript: string | null
  companyId?: string | null
  userId?: string | null
  phone?: string | null
  intent?: VoiceIntent | null
  findings?: VoiceFinding[]
}): Promise<string | null> {
  const db = createServiceRoleClient()
  const id = opts.id ?? crypto.randomUUID()
  const mime = baseMime(opts.mimeType)
  const path = `${(opts.companyId ?? 'bez-firmy').replace(/[^\w-]/g, '_')}/${new Date().toISOString().slice(0, 7)}/${id}.${EXT[mime] ?? 'bin'}`
  let stored: string | null = null
  try {
    await ensureBucket(db)
    const { error } = await db.storage
      .from(VOICE_BUCKET)
      .upload(path, new Uint8Array(opts.buffer), { contentType: mime, upsert: false })
    if (error) throw new Error(error.message)
    stored = path
  } catch (e) {
    console.error('[voice/store] zapis pliku:', (e as Error).message?.slice(0, 200))
  }
  const { error } = await db.from('voice_messages').insert({
    id,
    company_id: opts.companyId ?? null,
    user_id: opts.userId ?? null,
    source: opts.source,
    phone: opts.phone ?? null,
    storage_path: stored,
    mime_type: mime,
    bytes: opts.buffer.byteLength,
    language: opts.language,
    transcript: opts.transcript,
    status: opts.transcript ? 'transcribed' : 'failed',
    intent: opts.intent ?? null,
    findings: opts.findings ?? [],
    expires_at: new Date(Date.now() + VOICE_RETENTION_DAYS * 86400_000).toISOString(),
  })
  if (error) {
    console.error('[voice/store] zapis wiersza:', error.code, error.message?.slice(0, 160))
    if (stored)
      await db.storage
        .from(VOICE_BUCKET)
        .remove([stored])
        .catch(() => null)
    return null
  }
  return id
}

/** Id do filtra .or() (bez przecinków i nawiasów, które zmieniłyby filtr). */
export const safeId = (id: string) => id.replace(/[^\w-]/g, '')

export async function updateVoiceRows(ids: string[], patch: Partial<Omit<VoiceRow, 'id'>>) {
  if (!ids.length) return
  const { error } = await createServiceRoleClient().from('voice_messages').update(patch).in('id', ids)
  if (error) console.error('[voice/store] aktualizacja:', error.code)
}

export async function getVoiceRow(id: string): Promise<VoiceRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await createServiceRoleClient().from('voice_messages').select('*').eq('id', id).maybeSingle()
  return (data as VoiceRow | null) ?? null
}

/** Nagranie czekające na TAK / NIE / numer firmy od tej osoby (najnowsze, w oknie minut). */
export async function pendingVoiceConfirmation(
  userId: string,
  phone: string,
  minutes: number,
): Promise<VoiceRow | null> {
  const { data, error } = await createServiceRoleClient()
    .from('voice_messages')
    .select('*')
    .eq('status', 'awaiting_confirmation')
    .eq('user_id', userId)
    .eq('phone', phone)
    .gte('created_at', new Date(Date.now() - minutes * 60_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) return null
  return ((data ?? [])[0] as VoiceRow | undefined) ?? null
}

/** Ostatnie nagranie z tego numeru (do „przekaż księgowej” bez treści), z ostatnich 2 godzin. */
export async function lastVoiceFromPhone(phone: string, userId: string): Promise<VoiceRow | null> {
  const { data, error } = await createServiceRoleClient()
    .from('voice_messages')
    .select('*')
    .eq('phone', phone)
    .or(`user_id.eq.${safeId(userId)},user_id.is.null`)
    .gte('created_at', new Date(Date.now() - 2 * 3600_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
  if (error) return null
  return ((data ?? [])[0] as VoiceRow | undefined) ?? null
}

export async function downloadVoice(row: VoiceRow): Promise<Blob | null> {
  if (!row.storage_path) return null
  const { data, error } = await createServiceRoleClient().storage.from(VOICE_BUCKET).download(row.storage_path)
  return error ? null : data
}

/** Usunięcie nagrania (plik i wiersz) – na prośbę autora. */
export async function deleteVoice(row: VoiceRow) {
  const db = createServiceRoleClient()
  if (row.storage_path)
    await db.storage
      .from(VOICE_BUCKET)
      .remove([row.storage_path])
      .catch(() => null)
  await db.from('voice_messages').delete().eq('id', row.id)
}

/** Cron: pliki starsze niż okres przechowywania są usuwane (wiersz z transkrypcją zostaje). */
export async function purgeExpiredVoice(deadline: number): Promise<{ removed: number } | { error: string }> {
  const db = createServiceRoleClient()
  let removed = 0
  while (Date.now() < deadline) {
    const { data, error } = await db
      .from('voice_messages')
      .select('id, storage_path')
      .not('storage_path', 'is', null)
      .lt('expires_at', new Date().toISOString())
      .limit(200)
    if (error) return error.code === '42P01' ? { removed } : { error: safeErrorText(error.message) }
    const rows = (data ?? []) as { id: string; storage_path: string }[]
    if (!rows.length) break
    await db.storage
      .from(VOICE_BUCKET)
      .remove(rows.map(r => r.storage_path))
      .catch(() => null)
    await db
      .from('voice_messages')
      .update({ storage_path: null, audio_deleted_at: new Date().toISOString() })
      .in(
        'id',
        rows.map(r => r.id),
      )
    removed += rows.length
    if (rows.length < 200) break
  }
  return { removed }
}
