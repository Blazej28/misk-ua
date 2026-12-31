import crypto from 'crypto'
import { db, isMissingTable, type Actor } from './server'
import { EXT, PHOTO_BUCKET, ensureBucket, readPhoto } from './photos'
import { recognizeTires, type TireImage } from './recognize'
import { EMPTY_READING, matchCustomer, type TireReading } from './reading'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

/**
 * Szkice przyjęcia ze zdjęć opon (WhatsApp): zdjęcia w prywatnym magazynie, odczyt AI i dopasowany klient.
 * Pracownik kończy przyjęcie w panelu; zdjęcia przechodzą wtedy do kompletu.
 */

export interface DraftPhoto {
  path: string
  mime: string
  bytes: number
}

export interface DraftRow {
  id: string
  company_id: string
  source: 'whatsapp' | 'app'
  phone: string | null
  user_id: string | null
  user_name: string | null
  customer_id: string | null
  plate: string | null
  caption: string | null
  reading: TireReading
  photos: DraftPhoto[]
  status: 'open' | 'used' | 'dismissed'
  set_id: string | null
  created_at: string
}

export const DRAFT_COLUMNS =
  'id, company_id, source, phone, user_id, user_name, customer_id, plate, caption, reading, photos, status, set_id, created_at'

async function storeDraftPhotos(companyId: string, draftId: string, images: TireImage[]): Promise<DraftPhoto[]> {
  await ensureBucket()
  const out: DraftPhoto[] = []
  for (let i = 0; i < images.length; i++) {
    const img = images[i]
    const ext = EXT[img.mime] ?? 'jpg'
    const path = `${companyId.replace(/[^\w-]/g, '_')}/drafts/${draftId}/${crypto.randomUUID()}.${ext}`
    const { error } = await db()
      .storage.from(PHOTO_BUCKET)
      .upload(path, img.bytes, { contentType: img.mime, upsert: false })
    if (!error) out.push({ path, mime: img.mime, bytes: img.bytes.byteLength })
  }
  return out
}

/** Zdjęcia z WhatsAppa → odczyt AI, klient z podpisu/rejestracji, szkic w bazie. null = brak tabeli (migracja). */
export async function createDraftFromPhotos(opts: {
  companyId: string
  images: TireImage[]
  caption: string | null
  phone: string | null
  actor: Actor
}): Promise<{ draft: DraftRow | null; reading: TireReading; customerName: string | null } | { error: string }> {
  const recognized = await recognizeTires({ images: opts.images, companyId: opts.companyId, caption: opts.caption })
  if (!recognized) return { error: 'recognize' }
  const reading = recognized ?? { ...EMPTY_READING }
  // na zdjęciu nie ma opon – nic nie zapisujemy
  if (!reading.is_tire) return { draft: null, reading, customerName: null }
  const d = db()
  const [customers, vehicles] = await Promise.all([
    allRows(d.from('tire_customers').select('id, name, phone').eq('company_id', opts.companyId).eq('archived', false)),
    allRows(d.from('tire_vehicles').select('customer_id, plate').eq('company_id', opts.companyId)),
  ])
  const match = matchCustomer(opts.caption, reading.plate, customers.data ?? [], vehicles.data ?? [])
  const id = crypto.randomUUID()
  const photos = await storeDraftPhotos(opts.companyId, id, opts.images)
  const { data, error } = await d
    .from('tire_intake_drafts')
    .insert({
      id,
      company_id: opts.companyId,
      source: 'whatsapp',
      phone: opts.phone,
      user_id: opts.actor.id,
      user_name: opts.actor.name,
      customer_id: match.customerId,
      plate: match.plate,
      caption: opts.caption?.slice(0, 1000) || null,
      reading,
      photos,
    })
    .select(DRAFT_COLUMNS)
    .single()
  if (error) {
    if (photos.length) await d.storage.from(PHOTO_BUCKET).remove(photos.map(p => p.path))
    return { error: safeErrorText(error.message) }
  }
  const customerName = match.customerId
    ? ((customers.data ?? []).find(c => c.id === match.customerId)?.name ?? null)
    : null
  return { draft: data as unknown as DraftRow, reading, customerName }
}

export async function listOpenDrafts(companyId: string): Promise<DraftRow[]> {
  const { data, error } = await db()
    .from('tire_intake_drafts')
    .select(DRAFT_COLUMNS)
    .eq('company_id', companyId)
    .eq('status', 'open')
    .order('created_at', { ascending: false })
    .limit(50)
  if (error) {
    if (isMissingTable(error.message) || /tire_intake_drafts/.test(error.message)) return []
    throw new Error(error.message)
  }
  return (data ?? []) as unknown as DraftRow[]
}

export async function getDraft(companyId: string, id: string): Promise<DraftRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db()
    .from('tire_intake_drafts')
    .select(DRAFT_COLUMNS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return (data as unknown as DraftRow) ?? null
}

export async function draftCompany(id: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const { data } = await db().from('tire_intake_drafts').select('company_id').eq('id', id).maybeSingle()
  return (data as { company_id?: string } | null)?.company_id ?? null
}

export async function dismissDraft(companyId: string, id: string): Promise<void> {
  await db()
    .from('tire_intake_drafts')
    .update({ status: 'dismissed', updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
    .eq('status', 'open')
}

export async function draftPhoto(
  companyId: string,
  id: string,
  index: number,
): Promise<{ data: ArrayBuffer; mime: string } | null> {
  const draft = await getDraft(companyId, id)
  const p = draft?.photos?.[index]
  if (!p) return null
  const data = await readPhoto(p.path)
  return data ? { data, mime: p.mime } : null
}

/** Po przyjęciu kompletu: zdjęcia szkicu stają się zdjęciami kompletu, szkic = użyty. */
export async function consumeDraft(companyId: string, draftId: string, setId: string, userId: string): Promise<void> {
  const draft = await getDraft(companyId, draftId)
  if (!draft || draft.status !== 'open') return
  const rows = (draft.photos ?? []).map(p => ({
    company_id: companyId,
    set_id: setId,
    storage_path: p.path,
    mime_type: p.mime,
    bytes: p.bytes,
    created_by: userId,
  }))
  if (rows.length) await db().from('tire_set_photos').insert(rows)
  await db()
    .from('tire_intake_drafts')
    .update({ status: 'used', set_id: setId, updated_at: new Date().toISOString() })
    .eq('id', draftId)
}
