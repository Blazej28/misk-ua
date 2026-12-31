import { createServiceRoleClient } from '@/lib/supabase/server'
import { COUNTRY, fmtDate } from './country'
import {
  addMonths,
  CONDITIONS,
  DEFAULT_SETTINGS,
  RIMS,
  SEASONS,
  CHANNELS,
  cleanHours,
  cleanMonthDay,
  cleanTread,
  isUuid,
  locationCode,
  minTread,
  needsReplacement,
  normPlate,
  num,
  phoneDigits,
  seasonPrice,
  setNumber,
  stayPeriod,
  str,
  todayLocal,
  treadThreshold,
  validEmail,
  type Condition,
  type Rims,
  type Season,
  type TireSettings,
} from './core'
import { T } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/**
 * Przechowalnia opon – zapis i odczyt z bazy (tylko serwer, service_role).
 * Wszystkie funkcje dostają company_id sprawdzone wcześniej w trasie API.
 */

type Db = ReturnType<typeof createServiceRoleClient>
export const db = (): Db => createServiceRoleClient()
export type Actor = { id: string; name: string }
type R<X> = X | { error: string }

export const isMissingTable = (m: string) =>
  /tire_[a-z_]+.*(does not exist|schema cache)|Could not find the table/i.test(m)

export interface CustomerRow {
  id: string
  company_id: string
  kind: 'person' | 'company'
  name: string
  tax_id: string | null
  phone: string | null
  email: string | null
  address: string | null
  postal_code: string | null
  city: string | null
  contractor_id: string | null
  price_season: number | null
  preferred_channel: 'sms' | 'email' | 'whatsapp'
  consent_reminders: boolean
  booking_token: string
  notes: string | null
  archived: boolean
  created_at: string
}

export interface SetRow {
  id: string
  company_id: string
  number: string
  customer_id: string
  vehicle_id: string | null
  season: Season
  with_rims: boolean
  quantity: number
  brand: string | null
  model: string | null
  size: string | null
  dot: string | null
  tread_mm: number[]
  condition: Condition
  damages: string | null
  rims: Rims
  rims_info: string | null
  tpms: boolean
  tpms_info: string | null
  status: 'stored' | 'released' | 'disposed'
  location_id: string | null
  stored_at: string | null
  storage_until: string | null
  price_season: number | null
  needs_replacement: boolean
  replacement_notified_at: string | null
  end_notified_for: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface LocationRow {
  id: string
  sector: string
  rack: string
  shelf: string
  capacity: number
  active: boolean
}

// ───────────────────────── ustawienia ─────────────────────────

export async function getSettings(companyId: string): Promise<TireSettings> {
  const { data } = await db().from('tire_settings').select('*').eq('company_id', companyId).maybeSingle()
  if (!data) return { ...DEFAULT_SETTINGS, company_id: companyId }
  return {
    ...DEFAULT_SETTINGS,
    ...data,
    price_season: Number(data.price_season ?? 0),
    min_tread_summer: Number(data.min_tread_summer),
    min_tread_winter: Number(data.min_tread_winter),
    booking_hours: cleanHours(data.booking_hours),
  }
}

export async function saveSettings(companyId: string, body: Record<string, unknown>): Promise<R<TireSettings>> {
  const cur = await getSettings(companyId)
  const clampN = (v: unknown, d: number, lo: number, hi: number) => {
    const n = num(v)
    return n === null ? d : Math.min(hi, Math.max(lo, n))
  }
  const row = {
    company_id: companyId,
    price_season: clampN(body.price_season, cur.price_season, 0, 100000),
    vat_rate: COUNTRY.vatRates.includes(String(body.vat_rate)) ? String(body.vat_rate) : cur.vat_rate,
    storage_months: Math.round(clampN(body.storage_months, cur.storage_months, 1, 24)),
    spring_reminder: cleanMonthDay(body.spring_reminder) ?? cur.spring_reminder,
    autumn_reminder: cleanMonthDay(body.autumn_reminder) ?? cur.autumn_reminder,
    min_tread_summer: clampN(body.min_tread_summer, cur.min_tread_summer, 0, 12),
    min_tread_winter: clampN(body.min_tread_winter, cur.min_tread_winter, 0, 12),
    storage_end_days: Math.round(clampN(body.storage_end_days, cur.storage_end_days, 1, 90)),
    booking_enabled: typeof body.booking_enabled === 'boolean' ? body.booking_enabled : cur.booking_enabled,
    booking_hours: body.booking_hours ? cleanHours(body.booking_hours) : cur.booking_hours,
    auto_email: typeof body.auto_email === 'boolean' ? body.auto_email : cur.auto_email,
    auto_sms: typeof body.auto_sms === 'boolean' ? body.auto_sms : cur.auto_sms,
    number_prefix:
      (str(body.number_prefix, 6) ?? cur.number_prefix).replace(/[^\p{L}\p{N}]/gu, '') || COUNTRY.numberPrefix,
    updated_at: new Date().toISOString(),
  }
  const { error } = await db().from('tire_settings').upsert(row, { onConflict: 'company_id' })
  if (error) return { error: safeErrorText(error.message) }
  return getSettings(companyId)
}

/** Kolejny numer kompletu (licznik w ustawieniach; przy kolizji próbujemy dalej). */
async function nextSetNumber(companyId: string): Promise<string> {
  const s = await getSettings(companyId)
  const year = Number(todayLocal().slice(0, 4))
  let n = Math.max(1, s.next_number)
  for (let i = 0; i < 50; i++, n++) {
    const candidate = setNumber(s.number_prefix, year, n)
    const { data } = await db()
      .from('tire_sets')
      .select('id')
      .eq('company_id', companyId)
      .eq('number', candidate)
      .maybeSingle()
    if (!data) {
      await db()
        .from('tire_settings')
        .upsert({ company_id: companyId, next_number: n + 1 }, { onConflict: 'company_id' })
      return candidate
    }
  }
  return setNumber(s.number_prefix, year, Date.now() % 100000)
}

// ───────────────────────── historia ─────────────────────────

export async function addEvent(
  companyId: string,
  e: {
    set_id?: string | null
    customer_id?: string | null
    kind: string
    label: string
    data?: Record<string, unknown>
    actor?: Actor | null
  },
) {
  await db()
    .from('tire_events')
    .insert({
      company_id: companyId,
      set_id: e.set_id ?? null,
      customer_id: e.customer_id ?? null,
      kind: e.kind,
      label: e.label.slice(0, 500),
      data: e.data ?? {},
      user_id: e.actor?.id ?? null,
      user_name: e.actor?.name ?? null,
    })
}

// ───────────────────────── klienci ─────────────────────────

function customerFields(
  body: Record<string, unknown>,
  partial: boolean,
): { error: string } | { fields: Record<string, unknown> } {
  const out: Record<string, unknown> = {}
  const has = (k: string) => k in body
  if (!partial || has('name')) {
    const name = str(body.name, 200)
    if (!name) return { error: T.err.nameRequired }
    out.name = name
  }
  if (!partial || has('kind')) out.kind = body.kind === 'company' ? 'company' : 'person'
  if (!partial || has('phone')) {
    const p = str(body.phone, 40)
    if (p && !phoneDigits(p)) return { error: T.err.badPhone }
    out.phone = p
  }
  if (!partial || has('email')) {
    const e = str(body.email, 200)
    if (e && !validEmail(e)) return { error: T.err.badEmail }
    out.email = e ? validEmail(e) : null
  }
  for (const k of ['tax_id', 'address', 'postal_code', 'city', 'notes'] as const)
    if (!partial || has(k)) out[k] = str(body[k], k === 'notes' ? 2000 : 200)
  if (!partial || has('price_season')) {
    const n = num(body.price_season)
    out.price_season = n !== null && n >= 0 ? n : null
  }
  if (!partial || has('preferred_channel'))
    out.preferred_channel = CHANNELS.includes(body.preferred_channel as never) ? body.preferred_channel : 'sms'
  if (!partial || has('consent_reminders')) out.consent_reminders = body.consent_reminders !== false
  if (has('contractor_id')) out.contractor_id = isUuid(body.contractor_id) ? body.contractor_id : null
  if (has('archived')) out.archived = body.archived === true
  if (!partial && !out.phone && !out.email) return { error: T.err.contactRequired }
  return { fields: out }
}

/**
 * id z przeglądarki (klient, komplet, pojazd, kontrahent) przyjmujemy tylko, gdy rekord należy do tej firmy –
 * inaczej podając cudzy UUID można było odczytać dane klienta innej firmy (audyt 15.12, C-1…C-3).
 */
export async function ownedId(table: string, companyId: string, id: unknown): Promise<string | null> {
  if (!isUuid(id)) return null
  const { data } = await db().from(table).select('id').eq('company_id', companyId).eq('id', id).maybeSingle()
  return data ? String(data.id) : null
}

/** Pole z id rekordu tej firmy: obce id → błąd zamiast zapisu. */
async function checkOwned(
  fields: Record<string, unknown>,
  key: string,
  table: string,
  companyId: string,
): Promise<boolean> {
  if (!(key in fields) || fields[key] === null) return true
  const ok = await ownedId(table, companyId, fields[key])
  if (!ok) fields[key] = null
  return !!ok
}

export async function createCustomer(
  companyId: string,
  body: Record<string, unknown>,
  actor: Actor,
): Promise<R<{ id: string }>> {
  const c = customerFields(body, false)
  if ('error' in c) return c
  if (!(await checkOwned(c.fields, 'contractor_id', 'invoice_contractors', companyId))) return { error: T.err.notFound }
  const { data, error } = await db()
    .from('tire_customers')
    .insert({ ...c.fields, company_id: companyId, created_by: actor.id })
    .select('id')
    .single()
  if (error) return { error: safeErrorText(error.message) }
  const plate = normPlate(body.plate)
  if (plate) await addVehicle(companyId, data.id, { plate, make: body.make, model: body.model })
  return { id: data.id }
}

export async function updateCustomer(
  companyId: string,
  id: string,
  body: Record<string, unknown>,
): Promise<R<{ ok: true }>> {
  const c = customerFields(body, true)
  if ('error' in c) return c
  const f = c.fields
  if (!(await checkOwned(f, 'contractor_id', 'invoice_contractors', companyId))) return { error: T.err.notFound }
  if (f.archived === true) {
    const { count } = await db()
      .from('tire_sets')
      .select('id', { count: 'exact', head: true })
      .eq('customer_id', id)
      .eq('status', 'stored')
    if (count) return { error: T.err.customerHasSets }
  }
  const { error } = await db()
    .from('tire_customers')
    .update({ ...f, updated_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('id', id)
  return error ? { error: safeErrorText(error.message) } : { ok: true }
}

export async function addVehicle(
  companyId: string,
  customerId: string,
  body: Record<string, unknown>,
): Promise<R<{ id: string }>> {
  const plate = normPlate(body.plate)
  if (!plate) return { error: T.err.plateRequired }
  const { data: c } = await db()
    .from('tire_customers')
    .select('id')
    .eq('company_id', companyId)
    .eq('id', customerId)
    .maybeSingle()
  if (!c) return { error: T.err.notFound }
  const { data, error } = await db()
    .from('tire_vehicles')
    .insert({
      company_id: companyId,
      customer_id: customerId,
      plate,
      make: str(body.make, 60),
      model: str(body.model, 60),
      vin: str(body.vin, 30),
      notes: str(body.notes, 500),
    })
    .select('id')
    .single()
  return error ? { error: safeErrorText(error.message) } : { id: data.id }
}

export async function updateVehicle(
  companyId: string,
  id: string,
  body: Record<string, unknown>,
): Promise<R<{ ok: true }>> {
  const patch: Record<string, unknown> = {}
  if ('plate' in body) {
    const plate = normPlate(body.plate)
    if (!plate) return { error: T.err.plateRequired }
    patch.plate = plate
  }
  for (const k of ['make', 'model', 'vin', 'notes'] as const)
    if (k in body) patch[k] = str(body[k], k === 'notes' ? 500 : 60)
  const { error } = await db().from('tire_vehicles').update(patch).eq('company_id', companyId).eq('id', id)
  return error ? { error: safeErrorText(error.message) } : { ok: true }
}

export async function deleteVehicle(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { error } = await db().from('tire_vehicles').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: safeErrorText(error.message) } : { ok: true }
}

export async function getCustomerCard(companyId: string, id: string) {
  const d = db()
  const { data: customer } = await d
    .from('tire_customers')
    .select('*')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (!customer) return null
  const [vehicles, sets, charges, appointments, events] = await Promise.all([
    d.from('tire_vehicles').select('*').eq('company_id', companyId).eq('customer_id', id).order('created_at'),
    d
      .from('tire_sets')
      .select(
        'id, number, season, brand, model, size, status, location_id, storage_until, needs_replacement, vehicle_id, stored_at',
      )
      .eq('company_id', companyId)
      .eq('customer_id', id)
      .order('created_at', { ascending: false }),
    d
      .from('tire_charges')
      .select(
        'id, description, amount, vat_rate, due_date, status, paid_at, payment_method, invoice_id, set_id, created_at',
      )
      .eq('company_id', companyId)
      .eq('customer_id', id)
      .order('created_at', { ascending: false }),
    d
      .from('tire_appointments')
      .select('id, starts_at, duration_min, kind, status, plate, notes, source')
      .eq('company_id', companyId)
      .eq('customer_id', id)
      .order('starts_at', { ascending: false })
      .limit(100),
    d
      .from('tire_events')
      .select('id, set_id, kind, label, user_name, at')
      .eq('company_id', companyId)
      .eq('customer_id', id)
      .order('at', { ascending: false })
      .limit(300),
  ])
  const invIds = [...new Set((charges.data ?? []).map(c => c.invoice_id).filter(Boolean))] as string[]
  const invoices = invIds.length
    ? ((await d.from('sales_invoices').select('id, number').eq('company_id', companyId).in('id', invIds)).data ?? [])
    : []
  return {
    customer: customer as CustomerRow,
    vehicles: vehicles.data ?? [],
    sets: sets.data ?? [],
    charges: (charges.data ?? []).map(c => ({
      ...c,
      invoice_number: invoices.find(i => i.id === c.invoice_id)?.number ?? null,
    })),
    appointments: appointments.data ?? [],
    events: events.data ?? [],
  }
}

// ───────────────────────── miejsca w magazynie ─────────────────────────

export async function listLocations(companyId: string): Promise<LocationRow[]> {
  const { data, error } = await allRows(
    db().from('tire_locations').select('id, sector, rack, shelf, capacity, active').eq('company_id', companyId),
  )
  if (error) throw new Error(error.message)
  return ((data ?? []) as LocationRow[]).sort((a, b) =>
    locationCode(a).localeCompare(locationCode(b), COUNTRY.locale, { numeric: true }),
  )
}

async function locationUse(
  companyId: string,
  locationId: string,
  exceptSet?: string,
): Promise<{ capacity: number; used: number; code: string } | null> {
  const { data: loc } = await db()
    .from('tire_locations')
    .select('sector, rack, shelf, capacity')
    .eq('company_id', companyId)
    .eq('id', locationId)
    .maybeSingle()
  if (!loc) return null
  let q = db()
    .from('tire_sets')
    .select('id', { count: 'exact', head: true })
    .eq('location_id', locationId)
    .eq('status', 'stored')
  if (exceptSet) q = q.neq('id', exceptSet)
  const { count } = await q
  return { capacity: Math.max(1, loc.capacity), used: count ?? 0, code: locationCode(loc) }
}

async function placeCheck(
  companyId: string,
  locationId: unknown,
  exceptSet?: string,
): Promise<R<{ id: string | null; code: string }>> {
  if (!isUuid(locationId)) return { id: null, code: '' }
  const u = await locationUse(companyId, locationId, exceptSet)
  if (!u) return { error: T.err.notFound }
  if (u.used >= u.capacity) return { error: T.err.placeFull }
  return { id: locationId, code: u.code }
}

export async function deleteLocation(companyId: string, id: string): Promise<R<{ ok: true }>> {
  const { count } = await db()
    .from('tire_sets')
    .select('id', { count: 'exact', head: true })
    .eq('location_id', id)
    .eq('status', 'stored')
  if (count) return { error: T.err.placeInUse }
  const { error } = await db().from('tire_locations').delete().eq('company_id', companyId).eq('id', id)
  return error ? { error: safeErrorText(error.message) } : { ok: true }
}

// ───────────────────────── komplety ─────────────────────────

export const SET_LIST_COLUMNS =
  'id, number, customer_id, vehicle_id, season, with_rims, quantity, brand, model, size, dot, tread_mm, condition, rims, tpms, status, location_id, stored_at, storage_until, needs_replacement, created_at'

function setFields(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const has = (k: string) => !partial || k in body
  if (has('season')) out.season = SEASONS.includes(body.season as Season) ? body.season : 'winter'
  if (has('with_rims')) out.with_rims = body.with_rims === true
  if (has('quantity')) out.quantity = Math.min(12, Math.max(1, Math.round(num(body.quantity) ?? 4)))
  for (const k of ['brand', 'model', 'size', 'dot', 'damages', 'rims_info', 'tpms_info', 'notes'] as const)
    if (has(k)) out[k] = str(body[k], k === 'notes' || k === 'damages' ? 2000 : 120)
  if (has('tread_mm')) out.tread_mm = cleanTread(body.tread_mm)
  if (has('condition')) out.condition = CONDITIONS.includes(body.condition as Condition) ? body.condition : 'good'
  if (has('rims')) out.rims = RIMS.includes(body.rims as Rims) ? body.rims : 'none'
  if (has('tpms')) out.tpms = body.tpms === true
  if (has('price_season')) {
    const n = num(body.price_season)
    out.price_season = n !== null && n >= 0 ? n : null
  }
  if (has('vehicle_id')) out.vehicle_id = isUuid(body.vehicle_id) ? body.vehicle_id : null
  if ('storage_until' in body)
    out.storage_until = /^\d{4}-\d{2}-\d{2}$/.test(String(body.storage_until)) ? body.storage_until : null
  return out
}

export async function getSet(companyId: string, id: string): Promise<SetRow | null> {
  const { data } = await db().from('tire_sets').select('*').eq('company_id', companyId).eq('id', id).maybeSingle()
  return (data as SetRow) ?? null
}

/** Przyjęcie nowego kompletu: numer, miejsce, sezon przechowywania, opłata, historia. */
export async function receiveNewSet(
  companyId: string,
  body: Record<string, unknown>,
  actor: Actor,
): Promise<R<{ id: string; number: string }>> {
  if (!isUuid(body.customer_id)) return { error: T.err.customerRequired }
  const { data: customer } = await db()
    .from('tire_customers')
    .select('*')
    .eq('company_id', companyId)
    .eq('id', body.customer_id)
    .maybeSingle()
  if (!customer) return { error: T.err.customerRequired }
  const f = setFields(body, false)
  if (!(await checkOwned(f, 'vehicle_id', 'tire_vehicles', companyId))) return { error: T.err.notFound }
  // nowa rejestracja wpisana przy przyjęciu
  if (!f.vehicle_id && normPlate(body.new_plate)) {
    const v = await addVehicle(companyId, customer.id, { plate: body.new_plate })
    if (!('error' in v)) f.vehicle_id = v.id
  }
  const place = await placeCheck(companyId, body.location_id)
  if ('error' in place) return place
  const settings = await getSettings(companyId)
  const number = await nextSetNumber(companyId)
  const today = todayLocal()
  const until = (f.storage_until as string | null) ?? addMonths(today, settings.storage_months)
  const nowIso = new Date().toISOString()
  const replace = needsReplacement(f as never, settings)
  const { data, error } = await db()
    .from('tire_sets')
    .insert({
      ...f,
      company_id: companyId,
      customer_id: customer.id,
      number,
      status: 'stored',
      location_id: place.id,
      stored_at: nowIso,
      storage_until: until,
      needs_replacement: replace,
      created_by: actor.id,
    })
    .select('id')
    .single()
  if (error) return { error: safeErrorText(error.message) }
  await startStay(
    companyId,
    data.id,
    customer,
    { ...f, number, price_season: f.price_season as number | null },
    place,
    until,
    actor,
    settings,
  )
  return { id: data.id, number }
}

async function startStay(
  companyId: string,
  setId: string,
  customer: { id: string; price_season: number | null },
  set: Record<string, unknown> & { number: string; price_season: number | null },
  place: { id: string | null; code: string },
  until: string,
  actor: Actor,
  settings: TireSettings,
) {
  const today = todayLocal()
  const period = stayPeriod(today)
  const { data: stay } = await db()
    .from('tire_stays')
    .insert({
      company_id: companyId,
      set_id: setId,
      season_label: period.label,
      received_by: actor.id,
      received_by_name: actor.name,
      location_id: place.id,
      tread_in: set.tread_mm ?? [],
      condition_in: set.condition ?? null,
    })
    .select('id')
    .single()
  await addEvent(companyId, {
    set_id: setId,
    customer_id: customer.id,
    kind: 'received',
    label: T.ev.received(place.code),
    actor,
    data: { location_id: place.id, until },
  })
  const price = seasonPrice(set, customer, settings)
  if (price > 0) {
    const desc = T.charges.storageDesc(set.number, T.seasonShort[(set.season as Season) ?? 'winter'], period.label)
    await db()
      .from('tire_charges')
      .insert({
        company_id: companyId,
        customer_id: customer.id,
        set_id: setId,
        stay_id: stay?.id ?? null,
        kind: 'storage',
        description: desc,
        amount: price,
        vat_rate: settings.vat_rate,
        due_date: today,
        created_by: actor.id,
      })
    await addEvent(companyId, {
      set_id: setId,
      customer_id: customer.id,
      kind: 'charge',
      label: T.ev.charge(desc),
      actor,
    })
  }
}

export async function updateSet(
  companyId: string,
  id: string,
  body: Record<string, unknown>,
  actor: Actor,
): Promise<R<{ ok: true }>> {
  const set = await getSet(companyId, id)
  if (!set) return { error: T.err.notFound }
  const f = setFields(body, true)
  if (!(await checkOwned(f, 'vehicle_id', 'tire_vehicles', companyId))) return { error: T.err.notFound }
  const settings = await getSettings(companyId)
  const merged = { ...set, ...f } as SetRow
  f.needs_replacement = needsReplacement(merged, settings)
  if (!f.needs_replacement) f.replacement_notified_at = null
  const { error } = await db()
    .from('tire_sets')
    .update({ ...f, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('company_id', companyId)
  if (error) return { error: safeErrorText(error.message) }
  await addEvent(companyId, { set_id: id, customer_id: set.customer_id, kind: 'edit', label: T.ev.edited, actor })
  return { ok: true }
}

/** Akcje na karcie kompletu: wydanie, ponowne przyjęcie, przeniesienie, stan, usługa, notatka, utylizacja. */
export async function setAction(
  companyId: string,
  id: string,
  body: Record<string, unknown>,
  actor: Actor,
): Promise<R<{ ok: true }>> {
  const set = await getSet(companyId, id)
  if (!set) return { error: T.err.notFound }
  const d = db()
  const now = new Date().toISOString()
  const settings = await getSettings(companyId)
  const base = { set_id: id, customer_id: set.customer_id, actor }
  switch (body.action) {
    case 'release': {
      if (set.status !== 'stored') return { error: T.err.notStored }
      const treadOut = 'tread_mm' in body ? cleanTread(body.tread_mm) : set.tread_mm
      const condOut = CONDITIONS.includes(body.condition as Condition) ? (body.condition as Condition) : set.condition
      await d
        .from('tire_sets')
        .update({
          status: 'released',
          location_id: null,
          tread_mm: treadOut,
          condition: condOut,
          needs_replacement: needsReplacement({ ...set, tread_mm: treadOut, condition: condOut }, settings),
          updated_at: now,
        })
        .eq('id', id)
      const { data: open } = await d
        .from('tire_stays')
        .select('id')
        .eq('set_id', id)
        .is('released_at', null)
        .order('received_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (open)
        await d
          .from('tire_stays')
          .update({
            released_at: now,
            released_by: actor.id,
            released_by_name: actor.name,
            tread_out: treadOut,
            condition_out: condOut,
            notes: str(body.notes, 1000),
          })
          .eq('id', open.id)
      await addEvent(companyId, { ...base, kind: 'released', label: T.ev.released, data: { from: set.location_id } })
      return { ok: true }
    }
    case 'receive': {
      if (set.status === 'stored') return { error: T.err.alreadyStored }
      const place = await placeCheck(companyId, body.location_id, id)
      if ('error' in place) return place
      const treadIn = 'tread_mm' in body ? cleanTread(body.tread_mm) : set.tread_mm
      const cond = CONDITIONS.includes(body.condition as Condition) ? (body.condition as Condition) : set.condition
      const until = /^\d{4}-\d{2}-\d{2}$/.test(String(body.storage_until))
        ? String(body.storage_until)
        : addMonths(todayLocal(), settings.storage_months)
      await d
        .from('tire_sets')
        .update({
          status: 'stored',
          location_id: place.id,
          stored_at: now,
          storage_until: until,
          end_notified_for: null,
          tread_mm: treadIn,
          condition: cond,
          needs_replacement: needsReplacement({ ...set, tread_mm: treadIn, condition: cond }, settings),
          replacement_notified_at: null,
          updated_at: now,
        })
        .eq('id', id)
      const { data: customer } = await d
        .from('tire_customers')
        .select('id, price_season')
        .eq('id', set.customer_id)
        .maybeSingle()
      await startStay(
        companyId,
        id,
        customer ?? { id: set.customer_id, price_season: null },
        { ...set, tread_mm: treadIn, condition: cond } as never,
        place,
        until,
        actor,
        settings,
      )
      return { ok: true }
    }
    case 'move': {
      if (set.status !== 'stored') return { error: T.err.notStored }
      const place = await placeCheck(companyId, body.location_id, id)
      if ('error' in place) return place
      const fromCode = set.location_id ? ((await locationUse(companyId, set.location_id))?.code ?? '') : ''
      await d.from('tire_sets').update({ location_id: place.id, updated_at: now }).eq('id', id)
      await addEvent(companyId, {
        ...base,
        kind: 'moved',
        label: T.ev.moved(fromCode, place.code),
        data: { from: set.location_id, to: place.id },
      })
      return { ok: true }
    }
    case 'condition': {
      const tread = cleanTread(body.tread_mm)
      const cond = CONDITIONS.includes(body.condition as Condition) ? (body.condition as Condition) : set.condition
      const damages = 'damages' in body ? str(body.damages, 2000) : set.damages
      const replace = needsReplacement({ ...set, tread_mm: tread, condition: cond }, settings)
      await d
        .from('tire_sets')
        .update({
          tread_mm: tread,
          condition: cond,
          damages,
          needs_replacement: replace,
          ...(replace ? {} : { replacement_notified_at: null }),
          updated_at: now,
        })
        .eq('id', id)
      const m = minTread(tread)
      const desc = [T.condition[cond], m !== null ? `${String(m).replace('.', ',')} mm` : null, damages]
        .filter(Boolean)
        .join(', ')
      await addEvent(companyId, {
        ...base,
        kind: 'condition',
        label: T.ev.condition(desc),
        data: { tread, condition: cond, before: { tread: set.tread_mm, condition: set.condition } },
      })
      return { ok: true }
    }
    case 'service': {
      const name = str(body.name, 200)
      if (!name) return { error: T.err.notFound }
      const price = num(body.price)
      await addEvent(companyId, { ...base, kind: 'service', label: T.ev.service(name), data: { price } })
      if (price !== null && price > 0) {
        await d.from('tire_charges').insert({
          company_id: companyId,
          customer_id: set.customer_id,
          set_id: id,
          kind: 'service',
          description: `${name} – ${set.number}`,
          amount: price,
          vat_rate: settings.vat_rate,
          due_date: todayLocal(),
          created_by: actor.id,
        })
        await addEvent(companyId, { ...base, kind: 'charge', label: T.ev.charge(name) })
      }
      return { ok: true }
    }
    case 'note': {
      const text = str(body.text, 2000)
      if (!text) return { ok: true }
      await addEvent(companyId, { ...base, kind: 'note', label: `${T.ev.note}: ${text}` })
      return { ok: true }
    }
    case 'dispose': {
      await d.from('tire_sets').update({ status: 'disposed', location_id: null, updated_at: now }).eq('id', id)
      const { data: open } = await d
        .from('tire_stays')
        .select('id')
        .eq('set_id', id)
        .is('released_at', null)
        .limit(1)
        .maybeSingle()
      if (open)
        await d
          .from('tire_stays')
          .update({ released_at: now, released_by: actor.id, released_by_name: actor.name, notes: T.ev.disposed })
          .eq('id', open.id)
      await addEvent(companyId, { ...base, kind: 'disposed', label: T.ev.disposed })
      return { ok: true }
    }
  }
  return { error: T.err.notFound }
}

export async function getSetCard(companyId: string, id: string) {
  const set = await getSet(companyId, id)
  if (!set) return null
  const d = db()
  const [customer, vehicle, location, stays, photos, events, charges, settings] = await Promise.all([
    d
      .from('tire_customers')
      .select('id, name, phone, email, kind, tax_id, booking_token, preferred_channel')
      .eq('company_id', companyId)
      .eq('id', set.customer_id)
      .maybeSingle(),
    set.vehicle_id
      ? d
          .from('tire_vehicles')
          .select('id, plate, make, model')
          .eq('company_id', companyId)
          .eq('id', set.vehicle_id)
          .maybeSingle()
      : null,
    set.location_id
      ? d
          .from('tire_locations')
          .select('id, sector, rack, shelf')
          .eq('company_id', companyId)
          .eq('id', set.location_id)
          .maybeSingle()
      : null,
    d
      .from('tire_stays')
      .select('*')
      .eq('company_id', companyId)
      .eq('set_id', id)
      .order('received_at', { ascending: false }),
    d
      .from('tire_set_photos')
      .select('id, caption, created_at')
      .eq('company_id', companyId)
      .eq('set_id', id)
      .order('created_at'),
    d
      .from('tire_events')
      .select('id, kind, label, user_name, at, data')
      .eq('company_id', companyId)
      .eq('set_id', id)
      .order('at', { ascending: false })
      .limit(300),
    d
      .from('tire_charges')
      .select('id, description, amount, status, due_date, invoice_id, paid_at')
      .eq('company_id', companyId)
      .eq('set_id', id)
      .order('created_at', { ascending: false }),
    getSettings(companyId),
  ])
  const locIds = [...new Set((stays.data ?? []).map(s => s.location_id).filter(Boolean))] as string[]
  const locs = locIds.length
    ? ((await d.from('tire_locations').select('id, sector, rack, shelf').eq('company_id', companyId).in('id', locIds))
        .data ?? [])
    : []
  return {
    set,
    customer: customer.data,
    vehicle: vehicle?.data ?? null,
    location: location?.data ? { ...location.data, code: locationCode(location.data) } : null,
    stays: (stays.data ?? []).map(s => ({ ...s, location_code: locationCode(locs.find(l => l.id === s.location_id)) })),
    photos: photos.data ?? [],
    events: events.data ?? [],
    charges: charges.data ?? [],
    threshold: treadThreshold(set.season, settings),
    bookingPath: customer.data ? `/o/${customer.data.booking_token}` : null,
  }
}

// ───────────────────────── panel, listy ─────────────────────────

export async function overview(companyId: string) {
  const d = db()
  const [sets, customers, vehicles, locations, charges, appts, outbox, drafts] = await Promise.all([
    allRows(
      d
        .from('tire_sets')
        .select(SET_LIST_COLUMNS)
        .eq('company_id', companyId)
        .order('created_at', { ascending: false }),
    ),
    allRows(
      d
        .from('tire_customers')
        .select('id, name, phone, email, kind, archived, price_season, preferred_channel')
        .eq('company_id', companyId),
    ),
    allRows(d.from('tire_vehicles').select('id, customer_id, plate, make, model').eq('company_id', companyId)),
    listLocations(companyId),
    allRows(
      d
        .from('tire_charges')
        .select('id, customer_id, amount, status, due_date, paid_at, created_at')
        .eq('company_id', companyId)
        .neq('status', 'cancelled'),
    ),
    d
      .from('tire_appointments')
      .select(
        'id, customer_id, set_id, starts_at, duration_min, kind, status, plate, contact_name, contact_phone, source',
      )
      .eq('company_id', companyId)
      .gte('starts_at', new Date(Date.now() - 86400000).toISOString())
      .in('status', ['requested', 'confirmed'])
      .order('starts_at')
      .limit(200),
    d
      .from('tire_messages')
      .select('id, customer_id, set_id, kind, channel, to_address, body, created_at')
      .eq('company_id', companyId)
      .in('channel', ['whatsapp', 'sms'])
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(100),
    // szkice przyjęcia ze zdjęć z WhatsAppa (brak tabeli przed migracją = pusta lista)
    d
      .from('tire_intake_drafts')
      .select('id, user_name, customer_id, plate, caption, reading, photos, created_at')
      .eq('company_id', companyId)
      .eq('status', 'open')
      .order('created_at', { ascending: false })
      .limit(50),
  ])
  if (sets.error) throw new Error(sets.error.message)
  return {
    sets: sets.data ?? [],
    customers: customers.data ?? [],
    vehicles: vehicles.data ?? [],
    locations,
    charges: charges.data ?? [],
    appointments: appts.data ?? [],
    outbox: outbox.data ?? [],
    drafts: (drafts.data ?? []).map(({ photos, ...r }) => ({
      ...r,
      photo_count: Array.isArray(photos) ? photos.length : 0,
    })),
    today: todayLocal(),
  }
}

// ───────────────────────── rozliczenia ─────────────────────────

export async function listCharges(companyId: string) {
  const d = db()
  const { data, error } = await allRows(
    d
      .from('tire_charges')
      .select(
        'id, customer_id, set_id, kind, description, amount, vat_rate, due_date, status, paid_at, payment_method, invoice_id, created_at',
      )
      .eq('company_id', companyId)
      .order('created_at', { ascending: false }),
  )
  if (error) throw new Error(error.message)
  const rows = data ?? []
  const invIds = [...new Set(rows.map(r => r.invoice_id).filter(Boolean))] as string[]
  const [{ data: invoices, error: invErr }, { data: customers, error: custErr }] = await Promise.all([
    rowsIn(invIds, part => d.from('sales_invoices').select('id, number').in('id', part)),
    allRows(d.from('tire_customers').select('id, name').eq('company_id', companyId)),
  ])
  if (invErr ?? custErr) throw new Error((invErr ?? custErr)!.message)
  return rows.map(r => ({
    ...r,
    customer_name: customers?.find(c => c.id === r.customer_id)?.name ?? '',
    invoice_number: invoices?.find(i => i.id === r.invoice_id)?.number ?? null,
  }))
}

export async function addCharge(
  companyId: string,
  body: Record<string, unknown>,
  actor: Actor,
): Promise<R<{ id: string }>> {
  if (!isUuid(body.customer_id)) return { error: T.err.customerRequired }
  const amount = num(body.amount)
  if (amount === null || amount < 0) return { error: T.err.amount }
  const desc = str(body.description, 300)
  if (!desc) return { error: T.err.amount }
  const settings = await getSettings(companyId)
  const { data: c } = await db()
    .from('tire_customers')
    .select('id')
    .eq('company_id', companyId)
    .eq('id', body.customer_id)
    .maybeSingle()
  if (!c) return { error: T.err.customerRequired }
  const setId = isUuid(body.set_id) ? await ownedId('tire_sets', companyId, body.set_id) : null
  if (isUuid(body.set_id) && !setId) return { error: T.err.notFound }
  const { data, error } = await db()
    .from('tire_charges')
    .insert({
      company_id: companyId,
      customer_id: body.customer_id,
      set_id: setId,
      kind: body.kind === 'service' ? 'service' : body.kind === 'storage' ? 'storage' : 'other',
      description: desc,
      amount,
      vat_rate: COUNTRY.vatRates.includes(String(body.vat_rate)) ? String(body.vat_rate) : settings.vat_rate,
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.due_date)) ? body.due_date : todayLocal(),
      created_by: actor.id,
    })
    .select('id')
    .single()
  if (error) return { error: safeErrorText(error.message) }
  await addEvent(companyId, {
    customer_id: body.customer_id as string,
    set_id: setId,
    kind: 'charge',
    label: T.ev.charge(desc),
    actor,
  })
  return { id: data.id }
}

export async function updateCharge(
  companyId: string,
  id: string,
  body: Record<string, unknown>,
  actor: Actor,
): Promise<R<{ ok: true }>> {
  const { data: ch } = await db()
    .from('tire_charges')
    .select('*')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  if (!ch) return { error: T.err.notFound }
  const patch: Record<string, unknown> = {}
  if (body.status === 'paid') {
    patch.status = 'paid'
    patch.paid_at = new Date().toISOString()
    patch.payment_method = ['cash', 'card', 'transfer'].includes(String(body.payment_method))
      ? body.payment_method
      : 'cash'
  } else if (body.status === 'unpaid') Object.assign(patch, { status: 'unpaid', paid_at: null, payment_method: null })
  else if (body.status === 'cancelled') patch.status = 'cancelled'
  if ('due_date' in body && /^\d{4}-\d{2}-\d{2}$/.test(String(body.due_date))) patch.due_date = body.due_date
  if ('amount' in body && !ch.invoice_id) {
    const n = num(body.amount)
    if (n !== null && n >= 0) patch.amount = n
  }
  if ('description' in body && !ch.invoice_id) patch.description = str(body.description, 300) ?? ch.description
  const { error } = await db().from('tire_charges').update(patch).eq('id', id)
  if (error) return { error: safeErrorText(error.message) }
  if (patch.status === 'paid')
    await addEvent(companyId, {
      customer_id: ch.customer_id,
      set_id: ch.set_id,
      kind: 'payment',
      label: T.ev.paid(ch.description),
      actor,
    })
  return { ok: true }
}

/** Dane do faktury w MiSK z zaznaczonych opłat jednego klienta (nabywca + pozycje brutto). */
export interface InvoicePrefill {
  buyer: { name: string; tax_id: string; address: string; postal_code: string; city: string; email: string }
  already_invoiced: number
  items: { name: string; unit: string; quantity: string; unit_price: string; vat_rate: string }[]
  charge_ids: string[]
}

export async function invoicePrefill(companyId: string, ids: string[]): Promise<R<InvoicePrefill>> {
  const clean = ids.filter(isUuid).slice(0, 100)
  if (!clean.length) return { error: T.err.notFound }
  const d = db()
  const { data: rows } = await d
    .from('tire_charges')
    .select('*')
    .eq('company_id', companyId)
    .in('id', clean)
    .neq('status', 'cancelled')
  if (!rows?.length) return { error: T.err.notFound }
  if (new Set(rows.map(r => r.customer_id)).size > 1) return { error: T.charges.oneCustomer }
  const { data: c } = await d
    .from('tire_customers')
    .select('*')
    .eq('company_id', companyId)
    .eq('id', rows[0].customer_id)
    .maybeSingle()
  let buyer = {
    name: c?.name ?? '',
    tax_id: c?.kind === 'company' ? (c?.tax_id ?? '') : '',
    address: c?.address ?? '',
    postal_code: c?.postal_code ?? '',
    city: c?.city ?? '',
    email: c?.email ?? '',
  }
  if (c?.contractor_id) {
    const { data: k } = await d
      .from('invoice_contractors')
      .select('name, nip, address, postal_code, city, email')
      .eq('company_id', companyId)
      .eq('id', c.contractor_id)
      .maybeSingle()
    if (k)
      buyer = {
        name: k.name ?? buyer.name,
        tax_id: k.nip ?? buyer.tax_id,
        address: k.address ?? buyer.address,
        postal_code: k.postal_code ?? buyer.postal_code,
        city: k.city ?? buyer.city,
        email: k.email ?? buyer.email,
      }
  }
  return {
    buyer,
    already_invoiced: rows.filter(r => r.invoice_id).length,
    items: rows.map(r => ({
      name: r.description,
      unit: T.charges.invoiceUnit,
      quantity: '1',
      unit_price: String(r.amount),
      vat_rate: r.vat_rate,
    })),
    charge_ids: rows.map(r => r.id),
  }
}

/** Po wystawieniu faktury w MiSK: opłaty dostają numer faktury (wywołuje trasa faktur). */
type ClaimedCharge = { customer_id: string; set_id: string | null }

/** Wiąże opłaty z nową fakturą przed jej wystawieniem; null = któraś ma już fakturę (dwie osoby fakturują to samo). */
export async function claimCharges(
  companyId: string,
  invoiceId: string,
  ids: unknown,
): Promise<ClaimedCharge[] | null> {
  const clean = [...new Set((Array.isArray(ids) ? ids : []).filter(isUuid))].slice(0, 100)
  if (!clean.length) return []
  const { data, error } = await db()
    .from('tire_charges')
    .update({ invoice_id: invoiceId })
    .eq('company_id', companyId)
    .in('id', clean)
    .is('invoice_id', null)
    .select('customer_id, set_id')
  if (error) throw new Error(error.message)
  return data.length === clean.length ? (data as ClaimedCharge[]) : null
}

/** Wpis „na fakturze” w historii klienta, z numerem nadanym przy wystawieniu. */
export async function logChargesInvoiced(
  companyId: string,
  invoiceId: string,
  charges: ClaimedCharge[],
): Promise<void> {
  if (!charges.length) return
  const { data: inv } = await db().from('sales_invoices').select('number').eq('id', invoiceId).maybeSingle()
  const seen = new Set<string>()
  for (const r of charges) {
    const k = `${r.customer_id}:${r.set_id}`
    if (seen.has(k)) continue
    seen.add(k)
    await addEvent(companyId, {
      customer_id: r.customer_id,
      set_id: r.set_id,
      kind: 'invoice',
      label: T.ev.invoiced(inv?.number ?? ''),
      data: { invoice_id: invoiceId },
    })
  }
}

// ───────────────────────── kalendarz ─────────────────────────

export async function listAppointments(companyId: string, from: string, to: string) {
  const { data, error } = await allRows(
    db()
      .from('tire_appointments')
      .select(
        'id, customer_id, set_id, plate, contact_name, contact_phone, starts_at, duration_min, kind, status, source, notes',
      )
      .eq('company_id', companyId)
      .gte('starts_at', from)
      .lt('starts_at', to)
      .order('starts_at'),
  )
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function overlaps(
  companyId: string,
  startsAt: string,
  minutes: number,
  exceptId?: string,
): Promise<boolean> {
  const s = Date.parse(startsAt)
  const { data } = await db()
    .from('tire_appointments')
    .select('id, starts_at, duration_min')
    .eq('company_id', companyId)
    .in('status', ['requested', 'confirmed'])
    .gte('starts_at', new Date(s - 8 * 3600000).toISOString())
    .lt('starts_at', new Date(s + minutes * 60000).toISOString())
  return (data ?? []).some(a => a.id !== exceptId && Date.parse(a.starts_at) + a.duration_min * 60000 > s)
}

export function fmtDay(iso: string) {
  return fmtDate(iso)
}
