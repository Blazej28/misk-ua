import crypto from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'
import { normalizePhone, phoneVariants } from '@/lib/phone'
import { safeErrorText } from '@/lib/security/safe-error'
import { isDate, isKind, isStage, isUuid, normPlate, num, str, todayLocal, type EntryKind, type Stage } from './core'

/**
 * Historia pojazdów – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API (albo z numeru pracownika na WhatsAppie).
 */

type Db = ReturnType<typeof createServiceRoleClient>
export const db = (): Db => createServiceRoleClient()

export type Actor = { id: string | null; name: string; workerId?: string | null }
type R<X> = X | { error: string }

export const isMissingTable = (m: string) =>
  /vehicle_history_[a-z_]+.*(does not exist|schema cache)|Could not find the table/i.test(m)

export const NEEDS_MIGRATION = 'Moduł „Historia pojazdów” czeka na aktualizację bazy. Spróbuj ponownie za kilka minut.'

export interface VehicleRow {
  id: string
  company_id: string
  plate: string
  make: string | null
  model: string | null
  year: number | null
  color: string | null
  vin: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  notes: string | null
  archived: boolean
  created_at: string
  updated_at: string
}

export interface EntryRow {
  id: string
  company_id: string
  vehicle_id: string | null
  kind: EntryKind
  performed_on: string
  mileage: number | null
  description: string | null
  products: string | null
  price: number | null
  invoice_number: string | null
  warranty_until: string | null
  next_visit_on: string | null
  current_stage: Stage
  source: 'app' | 'whatsapp'
  worker_id: string | null
  created_by: string | null
  created_by_name: string | null
  created_at: string
  updated_at: string
}

export interface PhotoRow {
  id: string
  company_id: string
  entry_id: string
  stage: Stage
  storage_path: string
  mime_type: string
  created_at: string
}

export interface WorkerRow {
  id: string
  company_id: string
  name: string
  phone: string
  active: boolean
  created_at: string
}

type ListEntryRow = Pick<
  EntryRow,
  'id' | 'vehicle_id' | 'kind' | 'performed_on' | 'mileage' | 'warranty_until' | 'next_visit_on'
>

const VEHICLE_COLS =
  'id, company_id, plate, make, model, year, color, vin, customer_name, customer_phone, customer_email, notes, archived, created_at, updated_at'
const ENTRY_COLS =
  'id, company_id, vehicle_id, kind, performed_on, mileage, description, products, price, invoice_number, warranty_until, next_visit_on, current_stage, source, worker_id, created_by, created_by_name, created_at, updated_at'
const PHOTO_COLS = 'id, company_id, entry_id, stage, storage_path, mime_type, created_at'

/* ---------- pojazdy ---------- */

function vehicleFields(b: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if ('make' in b) out.make = str(b.make, 60)
  if ('model' in b) out.model = str(b.model, 80)
  if ('year' in b) {
    const y = num(b.year)
    out.year = y && y >= 1900 && y <= 2100 ? Math.round(y) : null
  }
  if ('color' in b) out.color = str(b.color, 60)
  if ('vin' in b) out.vin = str(b.vin, 17)?.toUpperCase() ?? null
  if ('customer_name' in b) out.customer_name = str(b.customer_name, 200)
  if ('customer_phone' in b) out.customer_phone = str(b.customer_phone, 40)
  if ('customer_email' in b) out.customer_email = str(b.customer_email, 200)
  if ('notes' in b) out.notes = str(b.notes, 4000)
  if ('archived' in b) out.archived = b.archived === true
  return out
}

export async function listVehicles(companyId: string): Promise<
  R<{
    vehicles: VehicleRow[]
    entries: Pick<
      EntryRow,
      'id' | 'vehicle_id' | 'kind' | 'performed_on' | 'mileage' | 'warranty_until' | 'next_visit_on'
    >[]
    unassigned: number
  }>
> {
  const d = db()
  let vehicles: VehicleRow[]
  let entries: ListEntryRow[]
  try {
    ;[vehicles, entries] = await Promise.all([
      fetchAll<VehicleRow>((from, to) =>
        d
          .from('vehicle_history_vehicles')
          .select(VEHICLE_COLS)
          .eq('company_id', companyId)
          .order('plate')
          .order('id')
          .range(from, to),
      ),
      fetchAll<ListEntryRow>((from, to) =>
        d
          .from('vehicle_history_entries')
          .select('id, vehicle_id, kind, performed_on, mileage, warranty_until, next_visit_on')
          .eq('company_id', companyId)
          .order('performed_on', { ascending: false })
          .order('id')
          .range(from, to),
      ),
    ])
  } catch (err) {
    return { error: (err as Error).message }
  }
  return {
    vehicles,
    entries: entries.filter(x => x.vehicle_id),
    unassigned: entries.filter(x => !x.vehicle_id).length,
  }
}

export async function vehicleByPlate(companyId: string, plate: string): Promise<VehicleRow | null> {
  const p = normPlate(plate)
  if (!p) return null
  const { data } = await db()
    .from('vehicle_history_vehicles')
    .select(VEHICLE_COLS)
    .eq('company_id', companyId)
    .eq('plate', p)
    .maybeSingle()
  return (data as VehicleRow | null) ?? null
}

export async function knownPlates(companyId: string): Promise<string[]> {
  const rows = await fetchAll<{ plate: string }>((from, to) =>
    db().from('vehicle_history_vehicles').select('plate').eq('company_id', companyId).order('id').range(from, to),
  ).catch(() => [])
  return rows.map(r => r.plate)
}

export async function createVehicle(
  companyId: string,
  b: Record<string, unknown>,
  actor: Actor,
): Promise<R<VehicleRow>> {
  const plate = normPlate(b.plate)
  if (plate.length < 2) return { error: 'Wpisz numer rejestracyjny.' }
  const existing = await vehicleByPlate(companyId, plate)
  if (existing) return { error: `Pojazd ${plate} jest już w historii.` }
  const { data, error } = await db()
    .from('vehicle_history_vehicles')
    .insert({ company_id: companyId, plate, ...vehicleFields(b), created_by: actor.id })
    .select(VEHICLE_COLS)
    .single()
  if (error) return { error: error.message }
  return data as VehicleRow
}

/** Pojazd o tym numerze albo nowy (wpis z WhatsAppa z nieznanym jeszcze numerem). */
export async function ensureVehicle(companyId: string, plate: string, actor: Actor): Promise<R<VehicleRow>> {
  const found = await vehicleByPlate(companyId, plate)
  if (found) return found
  const r = await createVehicle(companyId, { plate }, actor)
  if ('error' in r) {
    // równoległa wiadomość mogła założyć ten sam pojazd
    const again = await vehicleByPlate(companyId, plate)
    return again ?? r
  }
  return r
}

export async function getVehicle(companyId: string, id: string): Promise<VehicleRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('vehicle_history_vehicles')
    .select(VEHICLE_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return (data as VehicleRow | null) ?? null
}

export async function updateVehicle(companyId: string, id: string, b: Record<string, unknown>): Promise<R<VehicleRow>> {
  const patch: Record<string, unknown> = { ...vehicleFields(b), updated_at: new Date().toISOString() }
  if ('plate' in b) {
    const plate = normPlate(b.plate)
    if (plate.length < 2) return { error: 'Wpisz numer rejestracyjny.' }
    const other = await vehicleByPlate(companyId, plate)
    if (other && other.id !== id) return { error: `Pojazd ${plate} jest już w historii.` }
    patch.plate = plate
  }
  const { data, error } = await db()
    .from('vehicle_history_vehicles')
    .update(patch)
    .eq('company_id', companyId)
    .eq('id', id)
    .select(VEHICLE_COLS)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!data) return { error: 'Nie znaleziono.' }
  return data as VehicleRow
}

export async function deleteVehicle(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { data: entries } = await db()
    .from('vehicle_history_entries')
    .select('id')
    .eq('company_id', companyId)
    .eq('vehicle_id', id)
  for (const e of entries ?? []) await deleteEntry(companyId, e.id as string)
  const { error } = await db().from('vehicle_history_vehicles').delete().eq('company_id', companyId).eq('id', id)
  if (error) return { error: error.message }
  return { ok: true }
}

/* ---------- wpisy ---------- */

function entryFields(b: Record<string, unknown>): R<Record<string, unknown>> {
  const out: Record<string, unknown> = {}
  if ('kind' in b) {
    if (!isKind(b.kind)) return { error: 'Wybierz rodzaj usługi.' }
    out.kind = b.kind
  }
  if ('performed_on' in b) {
    if (!isDate(b.performed_on)) return { error: 'Wpisz datę usługi.' }
    out.performed_on = b.performed_on
  }
  if ('mileage' in b) {
    const m = num(b.mileage)
    out.mileage = m !== null && m >= 0 && m <= 5_000_000 ? Math.round(m) : null
  }
  if ('description' in b) out.description = str(b.description, 4000)
  if ('products' in b) out.products = str(b.products, 4000)
  if ('price' in b) {
    const p = num(b.price)
    out.price = p !== null && p >= 0 && p < 10_000_000 ? round2(p) : null
  }
  if ('invoice_number' in b) out.invoice_number = str(b.invoice_number, 100)
  for (const k of ['warranty_until', 'next_visit_on'] as const) if (k in b) out[k] = isDate(b[k]) ? b[k] : null
  if ('vehicle_id' in b) out.vehicle_id = isUuid(b.vehicle_id) ? b.vehicle_id : null
  return out
}

export async function vehicleEntries(
  companyId: string,
  vehicleId: string,
): Promise<R<{ entries: EntryRow[]; photos: PhotoRow[] }>> {
  const { data, error } = await db()
    .from('vehicle_history_entries')
    .select(ENTRY_COLS)
    .eq('company_id', companyId)
    .eq('vehicle_id', vehicleId)
    .order('performed_on', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) return { error: error.message }
  const entries = (data ?? []) as EntryRow[]
  const photos = await photosOf(entries.map(e => e.id))
  return { entries, photos }
}

/** Wpisy z WhatsAppa bez numeru rejestracyjnego (do przypisania w programie). */
export async function unassignedEntries(companyId: string): Promise<R<{ entries: EntryRow[]; photos: PhotoRow[] }>> {
  const { data, error } = await db()
    .from('vehicle_history_entries')
    .select(ENTRY_COLS)
    .eq('company_id', companyId)
    .is('vehicle_id', null)
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) return { error: error.message }
  const entries = (data ?? []) as EntryRow[]
  return { entries, photos: await photosOf(entries.map(e => e.id)) }
}

async function photosOf(entryIds: string[]): Promise<PhotoRow[]> {
  if (!entryIds.length) return []
  const out: PhotoRow[] = []
  for (let i = 0; i < entryIds.length; i += 200) {
    const { data } = await db()
      .from('vehicle_history_photos')
      .select(PHOTO_COLS)
      .in('entry_id', entryIds.slice(i, i + 200))
      .order('created_at')
    out.push(...((data ?? []) as PhotoRow[]))
  }
  return out
}

export async function createEntry(
  companyId: string,
  b: Record<string, unknown>,
  actor: Actor,
  extra: { source?: 'app' | 'whatsapp'; whatsapp_message_id?: string | null; current_stage?: Stage } = {},
): Promise<R<EntryRow>> {
  const f = entryFields({ kind: 'other', performed_on: todayLocal(), ...b })
  if ('error' in f) return { error: String(f.error) }
  if (f.vehicle_id) {
    const v = await getVehicle(companyId, f.vehicle_id as string)
    if (!v) return { error: 'Nie znaleziono pojazdu.' }
  }
  const { data, error } = await db()
    .from('vehicle_history_entries')
    .insert({
      company_id: companyId,
      ...f,
      current_stage: extra.current_stage ?? 'other',
      source: extra.source ?? 'app',
      whatsapp_message_id: extra.whatsapp_message_id ?? null,
      worker_id: actor.workerId ?? null,
      created_by: actor.id,
      created_by_name: actor.name,
    })
    .select(ENTRY_COLS)
    .single()
  if (error) return { error: error.message }
  return data as EntryRow
}

export async function getEntry(companyId: string, id: string): Promise<EntryRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('vehicle_history_entries')
    .select(ENTRY_COLS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return (data as EntryRow | null) ?? null
}

export async function updateEntry(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
  extra: { current_stage?: Stage } = {},
): Promise<R<EntryRow>> {
  const f = entryFields(b)
  if ('error' in f) return { error: String(f.error) }
  if (f.vehicle_id) {
    const v = await getVehicle(companyId, f.vehicle_id as string)
    if (!v) return { error: 'Nie znaleziono pojazdu.' }
  }
  const { data, error } = await db()
    .from('vehicle_history_entries')
    .update({ ...f, ...extra, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
    .select(ENTRY_COLS)
    .maybeSingle()
  if (error) return { error: error.message }
  if (!data) return { error: 'Nie znaleziono.' }
  return data as EntryRow
}

export async function deleteEntry(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const photos = await photosOf([id])
  const mine = photos.filter(p => p.company_id === companyId)
  if (mine.length)
    await db()
      .storage.from(PHOTO_BUCKET)
      .remove(mine.map(p => p.storage_path))
  const { error } = await db().from('vehicle_history_entries').delete().eq('company_id', companyId).eq('id', id)
  if (error) return { error: error.message }
  return { ok: true }
}

/** Ostatni wpis tej osoby / tego pracownika z WhatsAppa (do „kolejnych zdjęć bez podpisu”). */
export async function recentWhatsAppEntry(
  companyId: string,
  who: { workerId?: string | null; userId?: string | null },
  withinMinutes: number,
): Promise<EntryRow | null> {
  const since = new Date(Date.now() - withinMinutes * 60_000).toISOString()
  let q = db()
    .from('vehicle_history_entries')
    .select(ENTRY_COLS)
    .eq('company_id', companyId)
    .eq('source', 'whatsapp')
    .gte('updated_at', since)
  if (who.workerId) q = q.eq('worker_id', who.workerId)
  else if (who.userId) q = q.eq('created_by', who.userId)
  else return null
  const { data } = await q.order('updated_at', { ascending: false }).limit(1)
  return ((data ?? [])[0] as EntryRow | undefined) ?? null
}

/** Dzisiejszy wpis pojazdu z ostatnich godzin (dokładamy do niego zdjęcia zamiast tworzyć nowy). */
export async function todaysEntryFor(
  companyId: string,
  vehicleId: string,
  kind: EntryKind | null,
): Promise<EntryRow | null> {
  const since = new Date(Date.now() - 6 * 3600_000).toISOString()
  const { data } = await db()
    .from('vehicle_history_entries')
    .select(ENTRY_COLS)
    .eq('company_id', companyId)
    .eq('vehicle_id', vehicleId)
    .eq('performed_on', todayLocal())
    .gte('updated_at', since)
    .order('updated_at', { ascending: false })
    .limit(5)
  const rows = (data ?? []) as EntryRow[]
  if (!kind) return rows[0] ?? null
  return rows.find(r => r.kind === kind || r.kind === 'other') ?? null
}

/* ---------- zdjęcia i pliki ---------- */

/** Prywatny magazyn Supabase Storage (bez publicznych adresów); podgląd przez /api/historia-pojazdow/photos/<id>. */
export const PHOTO_BUCKET = 'vehicle-history-photos'
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024
export const PHOTO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heic',
  'application/pdf': 'pdf',
}

let bucketReady = false
async function ensureBucket() {
  if (bucketReady) return
  const d = db()
  const { data } = await d.storage.getBucket(PHOTO_BUCKET)
  if (!data) {
    const { error } = await d.storage.createBucket(PHOTO_BUCKET, { public: false, fileSizeLimit: MAX_PHOTO_BYTES })
    if (error && !/exists/i.test(error.message)) throw new Error(error.message)
  }
  bucketReady = true
}

export async function savePhoto(
  companyId: string,
  entryId: string,
  file: { bytes: Uint8Array; mime: string },
  stage: Stage,
  actor: Actor,
): Promise<R<{ id: string }>> {
  const mime = (file.mime || '').toLowerCase()
  if (!PHOTO_EXT[mime]) return { error: 'Dodaj zdjęcie (JPG, PNG, WEBP, HEIC) albo PDF.' }
  if (file.bytes.byteLength > MAX_PHOTO_BYTES) return { error: 'Plik jest za duży (do 15 MB).' }
  await ensureBucket()
  const id = crypto.randomUUID()
  const path = `${companyId.replace(/[^\w-]/g, '_')}/${entryId}/${id}.${PHOTO_EXT[mime]}`
  const { error } = await db().storage.from(PHOTO_BUCKET).upload(path, file.bytes, { contentType: mime, upsert: false })
  if (error) return { error: safeErrorText(error.message) }
  const { error: e2 } = await db()
    .from('vehicle_history_photos')
    .insert({
      id,
      company_id: companyId,
      entry_id: entryId,
      stage: isStage(stage) ? stage : 'other',
      storage_path: path,
      mime_type: mime,
      bytes: file.bytes.byteLength,
      created_by: actor.id ?? (actor.workerId ? `worker:${actor.workerId}` : null),
    })
  if (e2) {
    await db().storage.from(PHOTO_BUCKET).remove([path])
    return { error: safeErrorText(e2.message) }
  }
  await db()
    .from('vehicle_history_entries')
    .update({ updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', entryId)
  return { id }
}

export async function photoRow(id: string): Promise<PhotoRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db().from('vehicle_history_photos').select(PHOTO_COLS).eq('id', id).maybeSingle()
  return (data as PhotoRow | null) ?? null
}

export async function readPhoto(path: string): Promise<ArrayBuffer | null> {
  const { data, error } = await db().storage.from(PHOTO_BUCKET).download(path)
  if (error || !data) return null
  return data.arrayBuffer()
}

export async function setPhotoStage(companyId: string, id: string, stage: Stage): Promise<R<{ ok: true }>> {
  const { error } = await db().from('vehicle_history_photos').update({ stage }).eq('company_id', companyId).eq('id', id)
  if (error) return { error: error.message }
  return { ok: true }
}

export async function deletePhoto(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const row = await photoRow(id)
  if (!row || row.company_id !== companyId) return { error: 'Nie znaleziono.' }
  await db().storage.from(PHOTO_BUCKET).remove([row.storage_path])
  await db().from('vehicle_history_photos').delete().eq('id', id)
  return { ok: true }
}

/* ---------- pracownicy WhatsApp ---------- */

export async function listWorkers(companyId: string): Promise<R<WorkerRow[]>> {
  const { data, error } = await db()
    .from('vehicle_history_workers')
    .select('id, company_id, name, phone, active, created_at')
    .eq('company_id', companyId)
    .order('name')
  if (error) return { error: error.message }
  return (data ?? []) as WorkerRow[]
}

export async function createWorker(companyId: string, b: Record<string, unknown>, actor: Actor): Promise<R<WorkerRow>> {
  const name = str(b.name, 120)
  const phone = normalizePhone(b.phone)
  if (!name) return { error: 'Wpisz imię i nazwisko pracownika.' }
  if (!phone) return { error: 'Введіть правильний номер телефону (наприклад, 050 123 45 67 або +380 50 123 45 67).' }
  const { data, error } = await db()
    .from('vehicle_history_workers')
    .insert({ company_id: companyId, name, phone, created_by: actor.id })
    .select('id, company_id, name, phone, active, created_at')
    .single()
  if (error) {
    if (error.code === '23505') return { error: 'Ten numer jest już na liście pracowników.' }
    return { error: error.message }
  }
  return data as WorkerRow
}

export async function updateWorker(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
): Promise<R<{ ok: true }>> {
  const patch: Record<string, unknown> = {}
  if ('name' in b) {
    const name = str(b.name, 120)
    if (!name) return { error: 'Wpisz imię i nazwisko pracownika.' }
    patch.name = name
  }
  if ('phone' in b) {
    const phone = normalizePhone(b.phone)
    if (!phone) return { error: 'Wpisz poprawny numer telefonu.' }
    patch.phone = phone
  }
  if ('active' in b) patch.active = b.active === true
  const { error } = await db().from('vehicle_history_workers').update(patch).eq('company_id', companyId).eq('id', id)
  if (error) return { error: error.code === '23505' ? 'Ten numer jest już na liście pracowników.' : error.message }
  return { ok: true }
}

export async function deleteWorker(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('vehicle_history_workers').delete().eq('company_id', companyId).eq('id', id)
  if (error) return { error: error.message }
  return { ok: true }
}

/** Aktywne wpisy pracownika (numer bez konta) we wszystkich firmach. */
export async function workersByPhone(phone: string): Promise<WorkerRow[]> {
  const e164 = normalizePhone(phone)
  if (!e164) return []
  const { data, error } = await db()
    .from('vehicle_history_workers')
    .select('id, company_id, name, phone, active, created_at')
    .in('phone', phoneVariants(e164))
    .eq('active', true)
  if (error) return []
  return (data ?? []) as WorkerRow[]
}
