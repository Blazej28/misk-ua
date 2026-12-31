import { belongsToCompany } from '@/lib/db/belongs'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { appBaseUrl } from '@/lib/email/signature'
import { getCompanyModules } from '@/lib/modules/server'
import { addDays, localDay, localToUtc, phoneDigits, todayLocal, validEmail } from '@/lib/przechowalnia/core'
import {
  CHANNELS,
  DEFAULT_SETTINGS,
  RESOURCE_KINDS,
  cleanHours,
  cleanSettings,
  clientCanChange,
  daySlots,
  dueReminders,
  eligibleResources,
  endOf,
  int,
  isDate,
  isFree,
  isTime,
  isUuid,
  proposeSlots,
  str,
  type BookingSettings,
  type Busy,
  type Channel,
  type Preference,
  type Resource,
  type ResourceKind,
  type Service,
  type Slot,
} from './core'
import { interpretAppointmentReply, interpretReply, type ReplyIntent } from './reply'
import { interpretWithAi } from './ai'
import { sendCustomerMessage, type CustomerMessageResult } from './send'
import { T, fmtSlot, fmtSlotList } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'
import { txRpc } from '@/lib/supabase/tx-rpc'

/**
 * Wizyty i rezerwacje – zapis i odczyt z bazy (tylko serwer, service_role).
 * Funkcje dostają company_id sprawdzone wcześniej w trasie API (albo z tokenu linku klienta).
 * Podwójnym rezerwacjom zapobiega sprawdzenie dostępności tutaj ORAZ ograniczenie EXCLUDE w bazie
 * (dwie osoby klikające ten sam termin w tej samej chwili – druga dostaje „termin zajęty”).
 */

type Db = ReturnType<typeof createServiceRoleClient>
export const db = (): Db => createServiceRoleClient()
export type Actor = { id: string; name: string }
type R<T> = T | { error: string }

export const isMissingTable = (m: string) =>
  /booking_[a-z_]+.*(does not exist|schema cache)|Could not find the table/i.test(m)
const isOverlapError = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '23P01' || /booking_no_double/.test(e.message ?? ''))

export const APPT_COLUMNS =
  'id, service_id, service_name, resource_id, contractor_key, customer_name, customer_phone, customer_email, channel, starts_at, ends_at, block_until, status, source, offer_id, token, notes, cancel_reason, created_at'

export interface Customer {
  name: string | null
  phone: string | null
  email: string | null
  channel: Channel | null
  contractor_key: string | null
}

export function cleanCustomer(b: Record<string, unknown>): Customer {
  const phone = str(b.customer_phone ?? b.phone, 40)
  return {
    name: str(b.customer_name ?? b.name, 200),
    phone: phone ? (phoneDigits(phone) ?? phone) : null,
    email: validEmail(b.customer_email ?? b.email),
    channel: CHANNELS.includes(b.channel as Channel) ? (b.channel as Channel) : null,
    contractor_key: str(b.contractor_key, 200),
  }
}

export const customerLink = (token: string) => `${appBaseUrl()}/w/${token}`

// ───────────────────────── ustawienia, usługi, zasoby ─────────────────────────

export async function getSettings(companyId: string): Promise<BookingSettings> {
  const { data } = await db().from('booking_settings').select('*').eq('company_id', companyId).maybeSingle()
  return data ? cleanSettings(data as Record<string, unknown>) : DEFAULT_SETTINGS
}

/** Stanowiska/pracownicy tej firmy z podanej listy (cudze i nieistniejące odpadają; błąd bazy nie znaczy „brak”). */
async function ownResources(companyId: string, ids: string[]): Promise<R<{ ids: string[] }>> {
  if (!ids.length) return { ids: [] }
  const { data, error } = await db().from('booking_resources').select('id').eq('company_id', companyId).in('id', ids)
  if (error) return { error: safeErrorText(error.message) }
  const own = new Set((data ?? []).map(r => String(r.id)))
  return { ids: ids.filter(id => own.has(id)) }
}

export async function saveSettings(companyId: string, body: Record<string, unknown>): Promise<R<BookingSettings>> {
  const s = cleanSettings(body, await getSettings(companyId))
  // Stanowisko z żądania musi być stanowiskiem tej firmy
  if (s.tire_resource_id) {
    const own = await ownResources(companyId, [s.tire_resource_id])
    if ('error' in own) return own
    s.tire_resource_id = own.ids[0] ?? null
  }
  const { error } = await db()
    .from('booking_settings')
    .upsert({ company_id: companyId, ...s, updated_at: new Date().toISOString() })
  return error ? { error: safeErrorText(error.message) } : s
}

export async function getCatalog(
  companyId: string,
  all = false,
): Promise<{
  services: (Service & { price: number | null; sort: number })[]
  resources: (Resource & { employee_id: string | null; sort: number })[]
}> {
  const d = db()
  let sq = d
    .from('booking_services')
    .select('id, name, duration_min, buffer_min, price, resource_ids, active, sort')
    .eq('company_id', companyId)
    .order('sort')
    .order('name')
  let rq = d
    .from('booking_resources')
    .select('id, kind, name, employee_id, hours, active, sort')
    .eq('company_id', companyId)
    .order('sort')
    .order('name')
  if (!all) {
    sq = sq.eq('active', true)
    rq = rq.eq('active', true)
  }
  const [s, r] = await Promise.all([sq, rq])
  if (s.error) throw new Error(s.error.message)
  if (r.error) throw new Error(r.error.message)
  return {
    services: (s.data ?? []).map(x => ({
      ...x,
      resource_ids: x.resource_ids ?? [],
      price: x.price === null ? null : Number(x.price),
    })),
    resources: (r.data ?? []).map(x => ({ ...x, hours: x.hours ? cleanHours(x.hours) : null })),
  }
}

export async function saveService(companyId: string, b: Record<string, unknown>): Promise<R<{ id: string }>> {
  const name = str(b.name, 200)
  if (!name) return { error: T.err.nameRequired }
  const own = await ownResources(companyId, Array.isArray(b.resource_ids) ? b.resource_ids.filter(isUuid) : [])
  if ('error' in own) return own
  const price =
    b.price === '' || b.price === null || b.price === undefined ? null : Number(String(b.price).replace(',', '.'))
  const row = {
    company_id: companyId,
    name,
    duration_min: int(b.duration_min, 5, 720, 30),
    buffer_min: int(b.buffer_min, 0, 240, 0),
    price: price !== null && Number.isFinite(price) ? price : null,
    resource_ids: own.ids,
    active: b.active !== false,
    sort: int(b.sort, 0, 9999, 0),
  }
  const q = isUuid(b.id)
    ? db().from('booking_services').update(row).eq('id', b.id).eq('company_id', companyId)
    : db().from('booking_services').insert(row)
  const { data, error } = await q.select('id').single()
  return error ? { error: safeErrorText(error.message) } : { id: data.id }
}

export async function saveResource(companyId: string, b: Record<string, unknown>): Promise<R<{ id: string }>> {
  const name = str(b.name, 200)
  if (!name) return { error: T.err.nameRequired }
  const row = {
    company_id: companyId,
    name,
    kind: RESOURCE_KINDS.includes(b.kind as ResourceKind) ? b.kind : 'employee',
    employee_id: await belongsToCompany('employees', str(b.employee_id, 100), companyId),
    hours: b.hours ? cleanHours(b.hours) : null,
    active: b.active !== false,
    sort: int(b.sort, 0, 9999, 0),
  }
  const q = isUuid(b.id)
    ? db().from('booking_resources').update(row).eq('id', b.id).eq('company_id', companyId)
    : db().from('booking_resources').insert(row)
  const { data, error } = await q.select('id').single()
  return error ? { error: safeErrorText(error.message) } : { id: data.id }
}

export async function deleteCatalogItem(
  companyId: string,
  type: 'service' | 'resource',
  id: string,
): Promise<R<{ ok: true }>> {
  const table = type === 'service' ? 'booking_services' : 'booking_resources'
  // nie kasujemy, gdy są przyszłe wizyty – wtedy tylko ukrywamy (active = false)
  const col = type === 'service' ? 'service_id' : 'resource_id'
  const { count } = await db()
    .from('booking_appointments')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', companyId)
    .eq(col, id)
    .eq('status', 'confirmed')
    .gte('starts_at', new Date().toISOString())
  const { error } =
    (count ?? 0) > 0
      ? await db().from(table).update({ active: false }).eq('id', id).eq('company_id', companyId)
      : await db().from(table).delete().eq('id', id).eq('company_id', companyId)
  return error ? { error: safeErrorText(error.message) } : { ok: true }
}

// ───────────────────────── dostępność ─────────────────────────

/** Zajęte przedziały: potwierdzone wizyty + wymiany opon z Przechowalni (na stanowisku wskazanym w ustawieniach). */
export async function loadBusy(
  companyId: string,
  from: string,
  to: string,
  settings?: BookingSettings,
  exceptId?: string,
): Promise<Busy[]> {
  const s = settings ?? (await getSettings(companyId))
  const d = db()
  const { data, error } = await allRows(
    d
      .from('booking_appointments')
      .select('id, resource_id, starts_at, block_until')
      .eq('company_id', companyId)
      .eq('status', 'confirmed')
      .lt('starts_at', to)
      .gt('block_until', from),
  )
  if (error) throw new Error(error.message)
  const busy: Busy[] = (data ?? [])
    .filter(a => a.id !== exceptId)
    .map(a => ({ resource_id: a.resource_id, starts_at: a.starts_at, block_until: a.block_until }))
  if (s.tire_resource_id) {
    const { data: tires } = await d
      .from('tire_appointments')
      .select('starts_at, duration_min')
      .eq('company_id', companyId)
      .in('status', ['requested', 'confirmed'])
      .gte('starts_at', new Date(Date.parse(from) - 8 * 3600000).toISOString())
      .lt('starts_at', to)
    for (const t of tires ?? [])
      busy.push({
        resource_id: s.tire_resource_id,
        starts_at: t.starts_at,
        block_until: endOf(t.starts_at, t.duration_min),
      })
  }
  return busy
}

async function serviceById(companyId: string, id: unknown): Promise<(Service & { price: number | null }) | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('booking_services')
    .select('id, name, duration_min, buffer_min, price, resource_ids, active')
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return data ? { ...data, resource_ids: data.resource_ids ?? [] } : null
}

/** Usługa „bez nazwy”, gdy firma nie zdefiniowała usług (wizyta o podanym czasie). */
const adHocService = (minutes: number): Service => ({
  id: '',
  name: '',
  duration_min: minutes,
  buffer_min: 0,
  resource_ids: [],
  active: true,
})

export async function slotsForDay(
  companyId: string,
  serviceId: unknown,
  date: string,
  resourceId?: string | null,
  minutes = 30,
  exceptId?: string,
): Promise<Slot[]> {
  const settings = await getSettings(companyId)
  const [{ resources }, service] = await Promise.all([getCatalog(companyId), serviceById(companyId, serviceId)])
  const from = localToUtc(date, '00:00')!
  const to = localToUtc(addDays(date, 1), '00:00')!
  const busy = await loadBusy(companyId, from, to, settings, exceptId)
  return daySlots({ date, settings, service: service ?? adHocService(minutes), resources, busy, resourceId })
}

export async function findSlots(
  companyId: string,
  o: {
    serviceId: unknown
    resourceId?: string | null
    fromDate?: string | null
    count?: number
    preference?: Preference
    minutes?: number
    exceptAppointmentId?: string
  },
): Promise<Slot[]> {
  const settings = await getSettings(companyId)
  const [{ resources }, service] = await Promise.all([getCatalog(companyId), serviceById(companyId, o.serviceId)])
  const fromDate = o.fromDate && isDate(o.fromDate) ? o.fromDate : todayLocal()
  const from = localToUtc(fromDate < todayLocal() ? todayLocal() : fromDate, '00:00')!
  const to = localToUtc(addDays(fromDate, settings.horizon_days + 1), '00:00')!
  const busy = await loadBusy(companyId, from, to, settings, o.exceptAppointmentId)
  return proposeSlots({
    settings,
    service: service ?? adHocService(o.minutes ?? 30),
    resources,
    busy,
    resourceId: o.resourceId ?? null,
    fromDate,
    horizon: settings.horizon_days,
    count: o.count ?? settings.offer_count,
    preference: o.preference,
  })
}

// ───────────────────────── wizyty ─────────────────────────

export interface NewAppointment {
  serviceId?: unknown
  resourceId?: unknown
  startsAt: string
  minutes?: number
  customer: Customer
  notes?: string | null
  source: 'app' | 'link' | 'sms' | 'whatsapp' | 'email' | 'waitlist'
  offerId?: string | null
  /** Panel: zapis poza godzinami pracy (właściciel wie, co robi). Nakładania się na zasobie nie da się wymusić. */
  outsideHours?: boolean
}

/**
 * Zapis wizyty: sprawdza, czy termin jest wolny (i w godzinach), dobiera wolny zasób, a baza drugi raz pilnuje nakładania.
 */
export async function createAppointment(
  companyId: string,
  a: NewAppointment,
  actor: Actor | null,
): Promise<R<{ id: string; token: string; starts_at: string; resource_id: string | null }>> {
  const settings = await getSettings(companyId)
  const [{ resources }, service] = await Promise.all([getCatalog(companyId), serviceById(companyId, a.serviceId)])
  const svc = service ?? adHocService(int(a.minutes, 5, 720, 30))
  const start = Date.parse(a.startsAt)
  if (!Number.isFinite(start)) return { error: T.err.badDate }
  const end = start + svc.duration_min * 60000
  const block = end + (svc.buffer_min || 0) * 60000
  const busy = await loadBusy(
    companyId,
    new Date(start - 12 * 3600000).toISOString(),
    new Date(block + 3600000).toISOString(),
    settings,
  )
  const day = localDay(a.startsAt)
  if (!a.outsideHours) {
    const ok = daySlots({
      date: day,
      settings: { ...settings, lead_min: a.source === 'app' ? 0 : settings.lead_min, step_min: 5 },
      service: svc,
      resources,
      busy,
      resourceId: isUuid(a.resourceId) ? a.resourceId : null,
      now: new Date(Math.min(Date.now(), start - 1)),
    })
    if (!ok.some(s => Date.parse(s.start) === start)) return { error: T.err.slotTaken }
  }
  const active = resources.filter(r => r.active)
  let resourceId: string | null = null
  if (active.length) {
    const pool = isUuid(a.resourceId) ? active.filter(r => r.id === a.resourceId) : eligibleResources(svc, resources)
    const free = pool.find(r => isFree(r.id, start, block, busy))
    if (!free) return { error: T.err.slotTaken }
    resourceId = free.id
  } else if (!isFree(null, start, block, busy)) return { error: T.err.slotTaken }

  const row = {
    company_id: companyId,
    service_id: service?.id ?? null,
    service_name: service?.name ?? null,
    resource_id: resourceId,
    contractor_key: a.customer.contractor_key,
    customer_name: a.customer.name,
    customer_phone: a.customer.phone,
    customer_email: a.customer.email,
    channel: a.customer.channel,
    starts_at: new Date(start).toISOString(),
    ends_at: new Date(end).toISOString(),
    block_until: new Date(block).toISOString(),
    status: 'confirmed',
    source: a.source,
    offer_id: a.offerId ?? null,
    notes: a.notes ?? null,
    created_by: actor?.id ?? null,
  }
  const save = async () =>
    db().from('booking_appointments').insert(row).select('id, token, starts_at, resource_id').single()
  const { data, error } = a.offerId ? await acceptOffer(companyId, a.offerId, null, row, save) : await save()
  if (isOverlapError(error)) return { error: T.err.slotTaken }
  if (error || !data) return { error: safeErrorText(error?.message) }
  return data
}

type SavedVisit = { id: string; token: string; starts_at: string; resource_id: string | null }
type VisitResult = { data: SavedVisit | null; error: { message: string; code?: string } | null }

/**
 * Propozycja przyjęta razem z zapisaniem wizyty (`moveId` = null) albo jej przełożeniem – jedna transakcja
 * (misk_booking_accept_offer): przerwanie nie zostawia przyjętej propozycji bez wizyty, a dwa kliknięcia naraz
 * nie zapiszą dwóch wizyt (SEC-29). `save` = sam zapis wizyty, dla bazy bez migracji 540.
 */
async function acceptOffer(
  companyId: string,
  offerId: string,
  moveId: string | null,
  row: Record<string, unknown>,
  save: () => PromiseLike<VisitResult>,
): Promise<VisitResult> {
  const closed = { data: null, error: { message: T.msg.offerClosed } }
  const saved = await txRpc<SavedVisit | null>('misk_booking_accept_offer', {
    p_offer: offerId,
    p_company: companyId,
    p_move: moveId,
    p_row: row,
  })
  if (!saved.missing)
    return saved.error ? { data: null, error: saved.error } : saved.data ? { data: saved.data, error: null } : closed
  const claim = await db()
    .from('booking_offers')
    .update({ status: 'accepted', updated_at: new Date().toISOString() })
    .eq('id', offerId)
    .eq('status', 'open')
    .select('id')
  if (claim.error) return { data: null, error: claim.error }
  if (!claim.data?.length) return closed
  const release = async () => {
    const { error } = await db()
      .from('booking_offers')
      .update({ status: 'open' })
      .eq('id', offerId)
      .eq('status', 'accepted')
      .is('appointment_id', null)
    if (error) console.error('[bookings] zwolnienie propozycji:', error.message)
  }
  try {
    const r = await save()
    if (r.error || !r.data) await release()
    return r
  } catch (e) {
    await release()
    throw e
  }
}

type ApptRow = {
  id: string
  company_id?: string
  service_id: string | null
  service_name: string | null
  resource_id: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  contractor_key: string | null
  channel: Channel | null
  starts_at: string
  ends_at: string
  block_until: string
  status: string
  token: string
  created_at: string
}

export async function getAppointment(companyId: string, id: string): Promise<ApptRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('booking_appointments')
    .select(APPT_COLUMNS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return (data as ApptRow | null) ?? null
}

export async function listAppointments(companyId: string, from: string, to: string) {
  const d = db()
  const settings = await getSettings(companyId)
  const [a, tires] = await Promise.all([
    allRows(
      d
        .from('booking_appointments')
        .select(APPT_COLUMNS)
        .eq('company_id', companyId)
        .gte('starts_at', from)
        .lt('starts_at', to)
        .order('starts_at'),
    ),
    (await getCompanyModules(companyId)).tire_storage
      ? d
          .from('tire_appointments')
          .select('id, starts_at, duration_min, status, contact_name, plate, kind')
          .eq('company_id', companyId)
          .in('status', ['requested', 'confirmed', 'done'])
          .gte('starts_at', from)
          .lt('starts_at', to)
          .order('starts_at')
      : Promise.resolve({ data: [], error: null }),
  ])
  if (a.error) throw new Error(a.error.message)
  return {
    appointments: a.data ?? [],
    tires: (tires.data ?? []).map(t => ({ ...t, resource_id: settings.tire_resource_id })),
  }
}

async function companyName(companyId: string): Promise<string> {
  const { data } = await db().from('companies').select('name').eq('id', companyId).maybeSingle()
  return data?.name ?? ''
}

async function notifyOwner(companyId: string, title: string, body: string, link = '/wizyty') {
  await db()
    .from('client_notifications')
    .insert({ company_id: companyId, title, body, type: 'booking', status: 'unread', metadata: { link } })
}

/** Wysyła wiadomość do klienta i zapisuje ją w dzienniku modułu (dedupe_key = brak dubli przypomnień). */
export async function deliver(
  companyId: string,
  o: {
    kind: string
    customer: Pick<Customer, 'name' | 'phone' | 'email' | 'channel' | 'contractor_key'>
    text: string
    link?: string
    appointmentId?: string | null
    offerId?: string | null
    dedupeKey?: string
    template?: {
      key: 'booking_offer' | 'booking_reminder' | 'booking_slot_freed' | 'booking_confirmed'
      params: string[]
    }
  },
): Promise<CustomerMessageResult> {
  const d = db()
  if (o.dedupeKey) {
    const { data: dup } = await d
      .from('booking_messages')
      .select('id')
      .eq('company_id', companyId)
      .eq('dedupe_key', o.dedupeKey)
      .maybeSingle()
    if (dup) return { status: 'duplicate', channel: o.customer.channel ?? 'sms' }
  }
  const name = await companyName(companyId)
  const r = await sendCustomerMessage({
    companyId,
    to: {
      phone: o.customer.phone,
      email: o.customer.email,
      name: o.customer.name,
      contractorKey: o.customer.contractor_key,
    },
    channel: o.customer.channel ?? undefined,
    text: o.text,
    subject: T.msg.subject(name),
    link: o.link ? { label: T.msg.linkLabel, url: o.link } : undefined,
    purpose: 'booking',
    dedupeKey: o.dedupeKey,
    refType: o.appointmentId ? 'booking_appointment' : 'booking_offer',
    refId: o.appointmentId ?? o.offerId ?? undefined,
    waTemplate: o.template,
  })
  await d.from('booking_messages').insert({
    company_id: companyId,
    appointment_id: o.appointmentId ?? null,
    offer_id: o.offerId ?? null,
    direction: 'out',
    kind: o.kind,
    channel: r.channel,
    to_address: r.channel === 'email' ? o.customer.email : o.customer.phone,
    body: o.text,
    status: r.status === 'pending_approval' ? 'manual' : r.status,
    open_url: r.manualLink ?? null,
    dedupe_key: o.dedupeKey ?? null,
  })
  return r
}

async function logInbound(
  companyId: string,
  o: { offerId?: string | null; appointmentId?: string | null; channel: string; from: string | null; text: string },
) {
  await db()
    .from('booking_messages')
    .insert({
      company_id: companyId,
      offer_id: o.offerId ?? null,
      appointment_id: o.appointmentId ?? null,
      direction: 'in',
      kind: 'reply',
      channel: o.channel,
      to_address: o.from,
      body: o.text.slice(0, 2000),
      status: 'received',
    })
}

function apptCustomer(
  a: Pick<ApptRow, 'customer_name' | 'customer_phone' | 'customer_email' | 'channel' | 'contractor_key'>,
): Customer {
  return {
    name: a.customer_name,
    phone: a.customer_phone,
    email: a.customer_email,
    channel: a.channel,
    contractor_key: a.contractor_key,
  }
}

async function sendConfirmation(
  companyId: string,
  a: { id: string; token: string; starts_at: string },
  customer: Customer,
  serviceName: string | null,
) {
  return deliver(companyId, {
    kind: 'confirmed',
    customer,
    text: T.msg.confirmed(await companyName(companyId), serviceName, fmtSlot(a.starts_at)),
    link: customerLink(a.token),
    appointmentId: a.id,
    template: { key: 'booking_confirmed', params: [await companyName(companyId), fmtSlot(a.starts_at)] },
  })
}

export type ApptAction = 'done' | 'no_show' | 'cancel' | 'move' | 'assign' | 'notes'

export async function updateAppointment(
  companyId: string,
  id: string,
  b: Record<string, unknown>,
  by: 'owner' | 'client',
  /** Przełożenie z propozycji: propozycja przyjęta razem ze zmianą terminu */
  offerId?: string,
): Promise<R<{ ok: true; message?: CustomerMessageResult | null }>> {
  const a = await getAppointment(companyId, id)
  if (!a) return { error: T.err.notFound }
  const d = db()
  const action = String(b.action ?? '') as ApptAction
  const now = new Date().toISOString()
  if (action === 'done' || action === 'no_show') {
    const { error } = await d.from('booking_appointments').update({ status: action, updated_at: now }).eq('id', id)
    return error ? { error: safeErrorText(error.message) } : { ok: true }
  }
  if (action === 'notes') {
    const { error } = await d
      .from('booking_appointments')
      .update({ notes: str(b.notes, 2000), updated_at: now })
      .eq('id', id)
    return error ? { error: safeErrorText(error.message) } : { ok: true }
  }
  if (a.status !== 'confirmed') return { error: T.err.notActive }
  if (action === 'cancel') {
    if (by === 'client' && !clientCanChange(a.starts_at, (await getSettings(companyId)).cancel_until_hours))
      return { error: T.err.tooLate }
    const { error } = await d
      .from('booking_appointments')
      .update({
        status: 'cancelled',
        cancelled_at: now,
        cancel_reason: str(b.reason, 500) ?? (by === 'client' ? T.msg.byClient : null),
        updated_at: now,
      })
      .eq('id', id)
    if (error) return { error: safeErrorText(error.message) }
    let message: CustomerMessageResult | null = null
    if (by === 'owner' && b.notify === true)
      message = await deliver(companyId, {
        kind: 'cancelled',
        customer: apptCustomer(a),
        text: T.msg.cancelledByCompany(await companyName(companyId), fmtSlot(a.starts_at)),
        appointmentId: id,
      })
    if (by === 'client')
      await notifyOwner(
        companyId,
        T.msg.ownerCancelledTitle(a.customer_name ?? a.customer_phone ?? ''),
        fmtSlot(a.starts_at),
      )
    await offerFreedSlot(companyId, a)
    return { ok: true, message }
  }
  if (action === 'move' || action === 'assign') {
    const startsAt =
      action === 'assign'
        ? a.starts_at
        : typeof b.starts_at === 'string'
          ? b.starts_at
          : localToUtc(String(b.date ?? ''), String(b.time ?? ''))
    if (!startsAt) return { error: T.err.badDate }
    if (by === 'client' && !clientCanChange(a.starts_at, (await getSettings(companyId)).cancel_until_hours))
      return { error: T.err.tooLate }
    const minutes = Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60000)
    const buffer = Math.round((Date.parse(a.block_until) - Date.parse(a.ends_at)) / 60000)
    const s = Date.parse(startsAt)
    const settings = await getSettings(companyId)
    const { resources } = await getCatalog(companyId)
    const busy = await loadBusy(
      companyId,
      new Date(s - 12 * 3600000).toISOString(),
      new Date(s + (minutes + buffer + 60) * 60000).toISOString(),
      settings,
      id,
    )
    const wanted = isUuid(b.resource_id) ? b.resource_id : action === 'assign' ? null : a.resource_id
    const service = (await serviceById(companyId, a.service_id)) ?? adHocService(minutes)
    const pool = resources.filter(r => r.active)
    const candidates = wanted ? pool.filter(r => r.id === wanted) : pool.length ? eligibleResources(service, pool) : []
    const block = s + (minutes + buffer) * 60000
    const free = pool.length
      ? candidates.find(r => isFree(r.id, s, block, busy))
      : isFree(null, s, block, busy)
        ? { id: null }
        : undefined
    if (!free) return { error: T.err.slotTaken }
    if (by === 'client') {
      const ok = daySlots({ date: localDay(startsAt), settings, service, resources, busy, resourceId: free.id })
      if (!ok.some(x => Date.parse(x.start) === s)) return { error: T.err.slotTaken }
    }
    const old = { ...a }
    const row = {
      starts_at: new Date(s).toISOString(),
      ends_at: new Date(s + minutes * 60000).toISOString(),
      block_until: new Date(block).toISOString(),
      resource_id: free.id,
    }
    const save = async () =>
      d
        .from('booking_appointments')
        .update({ ...row, updated_at: now })
        .eq('id', id)
        .select('id, token, starts_at, resource_id')
        .single()
    const { error } = offerId ? await acceptOffer(companyId, offerId, id, row, save) : await save()
    if (isOverlapError(error)) return { error: T.err.slotTaken }
    if (error) return { error: safeErrorText(error.message) }
    let message: CustomerMessageResult | null = null
    if (action === 'move') {
      if (by === 'client')
        await notifyOwner(
          companyId,
          T.msg.ownerMovedTitle(a.customer_name ?? a.customer_phone ?? ''),
          `${fmtSlot(old.starts_at)} → ${fmtSlot(startsAt)}`,
        )
      else if (b.notify === true)
        message = await deliver(companyId, {
          kind: 'moved',
          customer: apptCustomer(a),
          text: T.msg.movedByCompany(await companyName(companyId), fmtSlot(startsAt)),
          link: customerLink(a.token),
          appointmentId: id,
        })
      if (Date.parse(old.starts_at) !== s) await offerFreedSlot(companyId, old)
    }
    return { ok: true, message }
  }
  return { error: T.err.badAction }
}

// ───────────────────────── propozycje terminów ─────────────────────────

export interface OfferRow {
  id: string
  company_id: string
  token: string
  contractor_key: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  channel: Channel | null
  service_id: string | null
  resource_id: string | null
  slots: Slot[]
  status: string
  appointment_id: string | null
  reschedule_of: string | null
  waitlist_id: string | null
  last_reply: string | null
  clarify_count: number
  expires_at: string
  created_at: string
}

const OFFER_COLUMNS =
  'id, company_id, token, contractor_key, customer_name, customer_phone, customer_email, channel, service_id, resource_id, slots, status, appointment_id, reschedule_of, waitlist_id, last_reply, clarify_count, expires_at, created_at'

function offerCustomer(o: OfferRow): Customer {
  return {
    name: o.customer_name,
    phone: o.customer_phone,
    email: o.customer_email,
    channel: o.channel,
    contractor_key: o.contractor_key,
  }
}

async function serviceName(companyId: string, id: string | null): Promise<string | null> {
  return id ? ((await serviceById(companyId, id))?.name ?? null) : null
}

/**
 * Nowa propozycja terminów: wolne terminy (albo wskazane ręcznie i sprawdzone), wiadomość do klienta.
 * reschedule_of = przełożenie istniejącej wizyty (stary termin zwalniamy dopiero po wyborze nowego).
 */
export async function createOffer(
  companyId: string,
  b: Record<string, unknown>,
  actor: Actor | null,
  opts: { send?: boolean; kind?: string; waitlistId?: string | null } = {},
): Promise<R<{ offer: OfferRow; message: CustomerMessageResult | null; text: string }>> {
  const customer = cleanCustomer(b)
  if (!customer.phone && !customer.email) return { error: T.err.noContact }
  const settings = await getSettings(companyId)
  const rescheduleOf = isUuid(b.reschedule_of) ? b.reschedule_of : null
  // Przekładana wizyta tylko z tej firmy
  if (rescheduleOf && !(await belongsToCompany('booking_appointments', rescheduleOf, companyId)))
    return { error: T.err.notFound }
  const [ownService, ownResource] = await Promise.all([
    belongsToCompany('booking_services', isUuid(b.service_id) ? b.service_id : null, companyId),
    belongsToCompany('booking_resources', isUuid(b.resource_id) ? b.resource_id : null, companyId),
  ])
  let slots: Slot[] = []
  if (Array.isArray(b.slots) && b.slots.length) {
    // terminy wybrane ręcznie: każdy musi być nadal wolny
    const wanted = b.slots
      .filter((s): s is { start: string; resource_id?: string | null } => !!s && typeof (s as Slot).start === 'string')
      .slice(0, 5)
    for (const w of wanted) {
      const day = await slotsForDay(
        companyId,
        b.service_id,
        localDay(w.start),
        isUuid(w.resource_id) ? w.resource_id : null,
      )
      const hit = day.find(s => s.start === new Date(w.start).toISOString())
      if (!hit) return { error: `${T.err.slotTaken} (${fmtSlot(w.start)})` }
      slots.push(hit)
    }
  } else {
    slots = await findSlots(companyId, {
      serviceId: b.service_id,
      resourceId: isUuid(b.resource_id) ? b.resource_id : null,
      fromDate: isDate(b.from_date) ? b.from_date : null,
      count: int(b.count, 1, 5, settings.offer_count),
      exceptAppointmentId: rescheduleOf ?? undefined,
    })
  }
  if (!slots.length) return { error: T.err.noSlots }
  const expires = new Date(
    Math.min(Date.now() + settings.offer_valid_hours * 3600000, Date.parse(slots[slots.length - 1].start)),
  ).toISOString()
  const { data, error } = await db()
    .from('booking_offers')
    .insert({
      company_id: companyId,
      contractor_key: customer.contractor_key,
      customer_name: customer.name,
      customer_phone: customer.phone,
      customer_email: customer.email,
      channel: customer.channel,
      service_id: ownService,
      resource_id: ownResource,
      slots,
      reschedule_of: rescheduleOf,
      waitlist_id: opts.waitlistId ?? null,
      expires_at: expires,
      created_by: actor?.id ?? null,
    })
    .select(OFFER_COLUMNS)
    .single()
  if (error) return { error: safeErrorText(error.message) }
  const offer = data as OfferRow
  const name = await companyName(companyId)
  const svc = await serviceName(companyId, offer.service_id)
  const text =
    opts.kind === 'slot_freed'
      ? T.msg.slotFreed(name, svc, fmtSlotList(slots))
      : T.msg.offer(name, svc, fmtSlotList(slots))
  const message =
    opts.send === false
      ? null
      : await deliver(companyId, {
          kind: opts.kind ?? 'offer',
          customer,
          text,
          link: customerLink(offer.token),
          offerId: offer.id,
          template: {
            key: opts.kind === 'slot_freed' ? 'booking_slot_freed' : 'booking_offer',
            params: [name, fmtSlotList(slots)],
          },
        })
  return { offer, message, text }
}

export async function getOffer(companyId: string, id: string): Promise<OfferRow | null> {
  if (!isUuid(id)) return null
  const { data } = await db()
    .from('booking_offers')
    .select(OFFER_COLUMNS)
    .eq('company_id', companyId)
    .eq('id', id)
    .maybeSingle()
  return (data as OfferRow | null) ?? null
}

export async function listOffers(companyId: string) {
  const d = db()
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const [offers, outbox] = await Promise.all([
    d
      .from('booking_offers')
      .select(OFFER_COLUMNS)
      .eq('company_id', companyId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(300),
    d
      .from('booking_messages')
      .select('id, offer_id, appointment_id, direction, kind, channel, to_address, body, status, open_url, created_at')
      .eq('company_id', companyId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500),
  ])
  if (offers.error) throw new Error(offers.error.message)
  return { offers: offers.data ?? [], messages: outbox.data ?? [] }
}

export interface ReplyOutcome {
  outcome:
    | 'booked'
    | 'taken'
    | 'new_options'
    | 'no_options'
    | 'clarify'
    | 'declined'
    | 'cancelled'
    | 'closed'
    | 'confirmed_visit'
  reply: string
  appointmentId?: string
  message?: CustomerMessageResult | null
}

/**
 * Zapis zmiany propozycji. Zamknąć (declined) można tylko otwartą: odrzucenie wysłane razem z rezerwacją
 * nie nadpisuje umówionego terminu (SEC-29). Zwraca false, gdy propozycję zamknięto w międzyczasie.
 */
async function patchOffer(id: string, patch: Record<string, unknown>): Promise<boolean> {
  let q = db()
    .from('booking_offers')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
  if (patch.status === 'declined') q = q.eq('status', 'open')
  const { data, error } = await q.select('id')
  if (error) console.error('[bookings] zapis propozycji:', error.message)
  return !!error || !!data?.length
}

/**
 * Odpowiedź klienta na propozycję (z SMS/WhatsAppa, wklejona w panelu albo z linku):
 * potwierdza termin TYLKO gdy jest jednoznaczny i nadal wolny; inaczej proponuje nowe albo prosi o doprecyzowanie.
 */
export async function handleOfferReply(
  offer: OfferRow,
  text: string,
  o: { channel: string; send: boolean; useAi?: boolean },
): Promise<ReplyOutcome> {
  const companyId = offer.company_id
  const settings = await getSettings(companyId)
  await logInbound(companyId, {
    offerId: offer.id,
    channel: o.channel,
    from: offer.customer_phone ?? offer.customer_email,
    text,
  })
  const finish = async (
    r: Omit<ReplyOutcome, 'message'>,
    patch: Record<string, unknown>,
    kind: string,
    link = true,
  ): Promise<ReplyOutcome> => {
    if (!(await patchOffer(offer.id, { ...patch, last_reply: text.slice(0, 1000) })))
      r = { outcome: 'closed', reply: T.msg.offerClosed }
    const message = o.send
      ? await deliver(companyId, {
          kind,
          customer: offerCustomer(offer),
          text: r.reply,
          link: link
            ? customerLink(
                r.appointmentId
                  ? ((await getAppointment(companyId, r.appointmentId))?.token ?? offer.token)
                  : offer.token,
              )
            : undefined,
          offerId: offer.id,
          appointmentId: r.appointmentId ?? null,
        })
      : null
    return { ...r, message }
  }
  if (offer.status !== 'open' || Date.parse(offer.expires_at) < Date.now()) {
    return finish({ outcome: 'closed', reply: T.msg.offerClosed }, {}, 'closed')
  }
  let intent: ReplyIntent = interpretReply(text, offer.slots)
  if (intent.kind === 'unclear' && settings.ai_replies && o.useAi !== false)
    intent = (await interpretWithAi(text, offer.slots)) ?? intent
  const svc = await serviceName(companyId, offer.service_id)

  if (intent.kind === 'pick') {
    const slot = offer.slots[intent.index]
    if (!slot)
      return finish(
        { outcome: 'clarify', reply: T.msg.clarify(fmtSlotList(offer.slots)) },
        { clarify_count: offer.clarify_count + 1 },
        'clarify',
      )
    return bookFromOffer(offer, slot, svc, o.channel, finish)
  }
  if (intent.kind === 'prefer') {
    const fresh = await findSlots(companyId, {
      serviceId: offer.service_id,
      resourceId: offer.resource_id,
      preference: intent.preference,
      fromDate: intent.preference.date ?? null,
      exceptAppointmentId: offer.reschedule_of ?? undefined,
    })
    if (fresh.length)
      return finish(
        { outcome: 'new_options', reply: T.msg.newOptions(fmtSlotList(fresh)) },
        { slots: fresh, clarify_count: 0 },
        'offer',
      )
    const any = await findSlots(companyId, {
      serviceId: offer.service_id,
      resourceId: offer.resource_id,
      exceptAppointmentId: offer.reschedule_of ?? undefined,
    })
    if (any.length)
      return finish({ outcome: 'no_options', reply: T.msg.noneThenOther(fmtSlotList(any)) }, { slots: any }, 'offer')
    return finish({ outcome: 'no_options', reply: T.msg.noneAtAll }, { status: 'declined' }, 'closed', false)
  }
  if (intent.kind === 'decline')
    return finish({ outcome: 'declined', reply: T.msg.declined }, { clarify_count: 0 }, 'declined')
  if (intent.kind === 'cancel') {
    const done = await finish(
      { outcome: 'cancelled', reply: T.msg.offerCancelled },
      { status: 'declined' },
      'closed',
      false,
    )
    if (done.outcome === 'cancelled')
      await notifyOwner(
        companyId,
        T.msg.ownerDeclinedTitle(offer.customer_name ?? offer.customer_phone ?? ''),
        text.slice(0, 300),
        '/wizyty/propozycje',
      )
    return done
  }
  // niejasne: prosimy o doprecyzowanie; za drugim razem dajemy znać firmie
  const candidates =
    'candidates' in intent && intent.candidates?.length ? intent.candidates.map(i => offer.slots[i]) : offer.slots
  if (offer.clarify_count >= 1)
    await notifyOwner(
      companyId,
      T.msg.ownerUnclearTitle(offer.customer_name ?? offer.customer_phone ?? ''),
      text.slice(0, 300),
      '/wizyty/propozycje',
    )
  return finish(
    { outcome: 'clarify', reply: T.msg.clarify(fmtSlotList(candidates)) },
    { clarify_count: offer.clarify_count + 1 },
    'clarify',
  )
}

async function bookFromOffer(
  offer: OfferRow,
  slot: Slot,
  svc: string | null,
  channel: string,
  finish: (
    r: Omit<ReplyOutcome, 'message'>,
    patch: Record<string, unknown>,
    kind: string,
    link?: boolean,
  ) => Promise<ReplyOutcome>,
): Promise<ReplyOutcome> {
  const companyId = offer.company_id
  const source = (
    ['sms', 'whatsapp', 'email', 'link'].includes(channel) ? channel : offer.waitlist_id ? 'waitlist' : 'app'
  ) as NewAppointment['source']
  let created: Awaited<ReturnType<typeof createAppointment>>
  if (offer.reschedule_of) {
    const moved = await updateAppointment(
      companyId,
      offer.reschedule_of,
      { action: 'move', starts_at: slot.start, resource_id: slot.resource_id },
      'owner',
      offer.id,
    )
    created =
      'error' in moved
        ? moved
        : { id: offer.reschedule_of, token: '', starts_at: slot.start, resource_id: slot.resource_id }
  } else {
    created = await createAppointment(
      companyId,
      {
        serviceId: offer.service_id,
        resourceId: slot.resource_id,
        startsAt: slot.start,
        customer: offerCustomer(offer),
        source,
        offerId: offer.id,
      },
      null,
    )
  }
  if (offer.reschedule_of && !('error' in created))
    await notifyOwner(
      companyId,
      T.msg.ownerMovedTitle(offer.customer_name ?? offer.customer_phone ?? ''),
      fmtSlot(slot.start),
    )
  if ('error' in created) {
    // Drugie kliknięcie albo odpowiedź na już przyjętą (odrzuconą) propozycję
    const { data: now, error } = await db().from('booking_offers').select('status').eq('id', offer.id).maybeSingle()
    if (error) throw new Error(error.message)
    if (now?.status !== 'open') return finish({ outcome: 'closed', reply: T.msg.offerClosed }, {}, 'closed')
    // ktoś zajął termin w międzyczasie – proponujemy najbliższe wolne
    const fresh = await findSlots(companyId, {
      serviceId: offer.service_id,
      resourceId: offer.resource_id,
      exceptAppointmentId: offer.reschedule_of ?? undefined,
    })
    if (!fresh.length)
      return finish({ outcome: 'no_options', reply: T.msg.noneAtAll }, { status: 'declined' }, 'closed', false)
    return finish(
      { outcome: 'taken', reply: T.msg.taken(fmtSlot(slot.start), fmtSlotList(fresh)) },
      { slots: fresh },
      'offer',
    )
  }
  if (offer.waitlist_id) await db().from('booking_waitlist').update({ status: 'booked' }).eq('id', offer.waitlist_id)
  if (!offer.reschedule_of)
    await notifyOwner(
      companyId,
      T.msg.ownerBookedTitle(offer.customer_name ?? offer.customer_phone ?? ''),
      `${svc ?? ''} ${fmtSlot(slot.start)}`.trim(),
    )
  const name = await companyName(companyId)
  return finish(
    { outcome: 'booked', reply: T.msg.confirmed(name, svc, fmtSlot(slot.start)), appointmentId: created.id },
    { status: 'accepted', appointment_id: created.id },
    'confirmed',
  )
}

/** Odpowiedź klienta, który ma umówioną wizytę (np. na przypomnienie): potwierdzenie, odwołanie albo prośba o inny termin. */
export async function handleAppointmentReply(
  a: ApptRow & { company_id: string },
  text: string,
  channel: string,
): Promise<ReplyOutcome | null> {
  const intent = interpretAppointmentReply(text)
  await logInbound(a.company_id, { appointmentId: a.id, channel, from: a.customer_phone, text })
  if (intent.kind === 'unclear') return null
  if (intent.kind === 'confirm') return { outcome: 'confirmed_visit', reply: T.msg.thanks(fmtSlot(a.starts_at)) }
  if (intent.kind === 'cancel') {
    const r = await updateAppointment(a.company_id, a.id, { action: 'cancel' }, 'client')
    return 'error' in r
      ? { outcome: 'clarify', reply: r.error === T.err.tooLate ? T.msg.tooLateCall : r.error }
      : { outcome: 'cancelled', reply: T.msg.cancelledOk(fmtSlot(a.starts_at)) }
  }
  const settings = await getSettings(a.company_id)
  if (!clientCanChange(a.starts_at, settings.cancel_until_hours))
    return { outcome: 'clarify', reply: T.msg.tooLateCall }
  const r = await createOffer(
    a.company_id,
    {
      ...apptCustomer(a),
      customer_name: a.customer_name,
      customer_phone: a.customer_phone,
      customer_email: a.customer_email,
      service_id: a.service_id,
      reschedule_of: a.id,
      from_date: intent.preference.date ?? null,
    },
    null,
    { send: false },
  )
  if ('error' in r) return { outcome: 'no_options', reply: T.msg.noneAtAll }
  return { outcome: 'new_options', reply: r.text }
}

/** Ostatnia otwarta propozycja albo najbliższa wizyta klienta (po numerze telefonu) – do odpowiedzi przychodzących. */
export async function findOpenByPhone(companyId: string, phone: string) {
  const p = phoneDigits(phone) ?? phone
  const d = db()
  const [{ data: offer }, { data: appt }] = await Promise.all([
    d
      .from('booking_offers')
      .select(OFFER_COLUMNS)
      .eq('company_id', companyId)
      .eq('customer_phone', p)
      .eq('status', 'open')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    d
      .from('booking_appointments')
      .select(`company_id, ${APPT_COLUMNS}`)
      .eq('company_id', companyId)
      .eq('customer_phone', p)
      .eq('status', 'confirmed')
      .gt('starts_at', new Date().toISOString())
      .order('starts_at')
      .limit(1)
      .maybeSingle(),
  ])
  return {
    offer: (offer as OfferRow | null) ?? null,
    appointment: (appt as (ApptRow & { company_id: string }) | null) ?? null,
  }
}

// ───────────────────────── zwolniony termin i lista oczekujących ─────────────────────────

/** Po odwołaniu/przełożeniu: zainteresowani z listy oczekujących (ten dzień w ich zakresie) dostają propozycję zwolnionego terminu. */
export async function offerFreedSlot(companyId: string, a: Pick<ApptRow, 'starts_at' | 'service_id' | 'resource_id'>) {
  if (Date.parse(a.starts_at) < Date.now() + 30 * 60000) return 0
  const day = localDay(a.starts_at)
  const { data: waiting } = await db()
    .from('booking_waitlist')
    .select('id, customer_name, customer_phone, customer_email, channel, contractor_key, service_id, resource_id')
    .eq('company_id', companyId)
    .eq('status', 'waiting')
    .lte('date_from', day)
    .gte('date_to', day)
    .order('created_at')
    .limit(20)
  let sent = 0
  for (const w of waiting ?? []) {
    if (sent >= 5) break
    if (w.resource_id && a.resource_id && w.resource_id !== a.resource_id) continue
    const serviceId = w.service_id ?? a.service_id
    const free = await slotsForDay(companyId, serviceId, day, w.resource_id ?? null)
    const slot = free.find(s => s.start === a.starts_at) ?? null
    if (!slot) continue
    const r = await createOffer(companyId, { ...w, service_id: serviceId, slots: [slot] }, null, {
      kind: 'slot_freed',
      waitlistId: w.id,
    })
    if ('error' in r) continue
    await db()
      .from('booking_waitlist')
      .update({ status: 'offered', notified_at: new Date().toISOString() })
      .eq('id', w.id)
    sent++
  }
  return sent
}

export async function listWaitlist(companyId: string) {
  const { data, error } = await db()
    .from('booking_waitlist')
    .select('*')
    .eq('company_id', companyId)
    .in('status', ['waiting', 'offered'])
    .order('date_from')
    .limit(500)
  if (error) throw new Error(error.message)
  return data ?? []
}

export async function saveWaitlist(companyId: string, b: Record<string, unknown>): Promise<R<{ id: string }>> {
  const c = cleanCustomer(b)
  if (!c.name) return { error: T.err.nameRequired }
  if (!c.phone && !c.email) return { error: T.err.noContact }
  const from = isDate(b.date_from) ? b.date_from : todayLocal()
  const to = isDate(b.date_to) && b.date_to >= from ? b.date_to : addDays(from, 14)
  // Usługa i stanowisko tylko z tej firmy (obce → puste pole)
  const [ownService, ownResource] = await Promise.all([
    belongsToCompany('booking_services', isUuid(b.service_id) ? b.service_id : null, companyId),
    belongsToCompany('booking_resources', isUuid(b.resource_id) ? b.resource_id : null, companyId),
  ])
  const row = {
    company_id: companyId,
    contractor_key: c.contractor_key,
    customer_name: c.name,
    customer_phone: c.phone,
    customer_email: c.email,
    channel: c.channel,
    service_id: ownService,
    resource_id: ownResource,
    date_from: from,
    date_to: to,
    notes: str(b.notes, 500),
    status: ['waiting', 'offered', 'booked', 'removed'].includes(String(b.status)) ? b.status : 'waiting',
  }
  const q = isUuid(b.id)
    ? db().from('booking_waitlist').update(row).eq('id', b.id).eq('company_id', companyId)
    : db().from('booking_waitlist').insert(row)
  const { data, error } = await q.select('id').single()
  return error ? { error: safeErrorText(error.message) } : { id: data.id }
}

// ───────────────────────── historia klienta ─────────────────────────

export async function customerHistory(
  companyId: string,
  q: { phone?: string | null; contractorKey?: string | null; name?: string | null },
) {
  let query = db()
    .from('booking_appointments')
    .select(APPT_COLUMNS)
    .eq('company_id', companyId)
    .order('starts_at', { ascending: false })
    .limit(500)
  const phone = q.phone ? (phoneDigits(q.phone) ?? q.phone.replace(/\s/g, '')) : null
  if (q.contractorKey) query = query.eq('contractor_key', q.contractorKey)
  else if (phone) query = query.eq('customer_phone', phone)
  else if (q.name && q.name.trim().length >= 2)
    query = query.ilike('customer_name', `%${q.name.trim().replace(/[%_]/g, '')}%`)
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data ?? []
}

/** Klienci z wizyt (do listy z historią): ostatnia wizyta, liczba wizyt, odwołane, niestawienia. */
export async function customersSummary(companyId: string) {
  const { data, error } = await allRows(
    db()
      .from('booking_appointments')
      .select('customer_name, customer_phone, customer_email, contractor_key, starts_at, status')
      .eq('company_id', companyId)
      .order('starts_at', { ascending: false }),
  )
  if (error) throw new Error(error.message)
  const map = new Map<
    string,
    {
      name: string | null
      phone: string | null
      email: string | null
      contractor_key: string | null
      last: string
      next: string | null
      total: number
      cancelled: number
      no_show: number
    }
  >()
  const now = new Date().toISOString()
  for (const a of data ?? []) {
    const key = a.contractor_key ?? a.customer_phone ?? a.customer_email ?? a.customer_name ?? '?'
    const m = map.get(key) ?? {
      name: a.customer_name,
      phone: a.customer_phone,
      email: a.customer_email,
      contractor_key: a.contractor_key,
      last: a.starts_at,
      next: null,
      total: 0,
      cancelled: 0,
      no_show: 0,
    }
    m.total++
    if (a.status === 'cancelled') m.cancelled++
    if (a.status === 'no_show') m.no_show++
    if (a.status === 'confirmed' && a.starts_at > now && (!m.next || a.starts_at < m.next)) m.next = a.starts_at
    if (a.starts_at <= now && (m.last > now || a.starts_at > m.last)) m.last = a.starts_at
    map.set(key, m)
  }
  return [...map.values()]
}

// ───────────────────────── przypomnienia (cron) ─────────────────────────

export async function runReminders(
  companyId: string,
  now = new Date(),
): Promise<{ reminders: number; expired: number }> {
  const settings = await getSettings(companyId)
  const d = db()
  const { count: expired } = await d
    .from('booking_offers')
    .update({ status: 'expired' }, { count: 'exact' })
    .eq('company_id', companyId)
    .eq('status', 'open')
    .lt('expires_at', now.toISOString())
  if (!settings.reminder_hours.length) return { reminders: 0, expired: expired ?? 0 }
  const max = Math.max(...settings.reminder_hours)
  const { data } = await allRows(
    d
      .from('booking_appointments')
      .select(APPT_COLUMNS)
      .eq('company_id', companyId)
      .eq('status', 'confirmed')
      .gt('starts_at', now.toISOString())
      .lt('starts_at', new Date(now.getTime() + (max + 1) * 3600000).toISOString()),
  )
  let reminders = 0
  const name = await companyName(companyId)
  for (const a of (data ?? []) as ApptRow[]) {
    for (const h of dueReminders(a, settings.reminder_hours, now)) {
      if (!a.customer_phone && !a.customer_email) continue
      const r = await deliver(companyId, {
        kind: 'reminder',
        customer: apptCustomer(a),
        text: T.msg.reminder(name, a.service_name, fmtSlot(a.starts_at)),
        link: customerLink(a.token),
        appointmentId: a.id,
        dedupeKey: `rem:${a.id}:${h}:${a.starts_at}`,
        template: { key: 'booking_reminder', params: [name, fmtSlot(a.starts_at)] },
      })
      if (r.status !== 'duplicate') reminders++
    }
  }
  return { reminders, expired: expired ?? 0 }
}

// ───────────────────────── link klienta /w/[token] ─────────────────────────

export async function byToken(
  token: string,
): Promise<{ offer: OfferRow | null; appointment: (ApptRow & { company_id: string }) | null }> {
  if (!/^[0-9a-f]{20,64}$/i.test(token)) return { offer: null, appointment: null }
  const d = db()
  const { data: appt } = await d
    .from('booking_appointments')
    .select(`company_id, ${APPT_COLUMNS}`)
    .eq('token', token)
    .maybeSingle()
  if (appt) return { offer: null, appointment: appt as ApptRow & { company_id: string } }
  const { data: offer } = await d.from('booking_offers').select(OFFER_COLUMNS).eq('token', token).maybeSingle()
  if (offer?.appointment_id) {
    const { data: a } = await d
      .from('booking_appointments')
      .select(`company_id, ${APPT_COLUMNS}`)
      .eq('id', offer.appointment_id)
      .maybeSingle()
    if (a) return { offer: offer as OfferRow, appointment: a as ApptRow & { company_id: string } }
  }
  return { offer: (offer as OfferRow | null) ?? null, appointment: null }
}

function companyContact(c: Record<string, unknown>) {
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  return {
    name: s(c.name) ?? '',
    phone: s(c.phone),
    email: s(c.email) ?? s(c.invoice_email),
    address: [s(c.address) ?? s(c.street), [s(c.postal_code), s(c.city)].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', '),
  }
}

export async function publicView(token: string, date?: string | null) {
  const { offer, appointment } = await byToken(token)
  const companyId = appointment?.company_id ?? offer?.company_id
  if (!companyId) return null
  if (!(await getCompanyModules(companyId)).bookings) return null
  const settings = await getSettings(companyId)
  const { data: company } = await db().from('companies').select('*').eq('id', companyId).maybeSingle()
  const serviceId = appointment?.service_id ?? offer?.service_id ?? null
  const svc = await serviceById(companyId, serviceId)
  // aktualnie wolne z zaproponowanych
  let offered: Slot[] = []
  if (offer && offer.status === 'open' && !appointment) {
    for (const s of offer.slots) {
      const free = await slotsForDay(companyId, serviceId, localDay(s.start), offer.resource_id)
      if (free.some(f => f.start === s.start)) offered.push(s)
    }
  }
  const days = Array.from({ length: settings.horizon_days }, (_, i) => addDays(todayLocal(), i)).filter(x =>
    settings.hours.days.includes(new Date(`${x}T12:00:00Z`).getUTCDay()),
  )
  let daySlotsList: Slot[] = []
  if (date && days.includes(date)) {
    const minutes = appointment
      ? Math.round((Date.parse(appointment.ends_at) - Date.parse(appointment.starts_at)) / 60000)
      : 30
    const all = await slotsForDay(companyId, serviceId, date, offer?.resource_id ?? null, minutes)
    daySlotsList = all
  }
  const canChange = appointment
    ? appointment.status === 'confirmed' && clientCanChange(appointment.starts_at, settings.cancel_until_hours)
    : !!offer && offer.status === 'open'
  return {
    company: company ? companyContact(company as Record<string, unknown>) : null,
    customer: appointment?.customer_name ?? offer?.customer_name ?? null,
    service: svc?.name ?? appointment?.service_name ?? null,
    appointment: appointment ? { starts_at: appointment.starts_at, status: appointment.status } : null,
    offer: offer ? { status: offer.status, slots: offered, expired: Date.parse(offer.expires_at) < Date.now() } : null,
    can_change: canChange,
    cancel_until_hours: settings.cancel_until_hours,
    days,
    day_slots: daySlotsList,
  }
}

export async function publicAction(
  token: string,
  b: Record<string, unknown>,
): Promise<R<{ ok: true; starts_at?: string }>> {
  const { offer, appointment } = await byToken(token)
  const companyId = appointment?.company_id ?? offer?.company_id
  if (!companyId || !(await getCompanyModules(companyId)).bookings) return { error: T.err.notFound }
  const action = String(b.action ?? '')
  const start =
    typeof b.start === 'string' && Number.isFinite(Date.parse(b.start)) ? new Date(b.start).toISOString() : null
  if (appointment) {
    if (action === 'cancel') {
      const r = await updateAppointment(companyId, appointment.id, { action: 'cancel' }, 'client')
      return 'error' in r ? r : { ok: true }
    }
    if (action === 'move' && start) {
      const r = await updateAppointment(companyId, appointment.id, { action: 'move', starts_at: start }, 'client')
      if ('error' in r) return r
      await deliver(companyId, {
        kind: 'confirmed',
        customer: apptCustomer(appointment),
        text: T.msg.confirmed(await companyName(companyId), appointment.service_name, fmtSlot(start)),
        link: customerLink(appointment.token),
        appointmentId: appointment.id,
      })
      return { ok: true, starts_at: start }
    }
    return { error: T.err.badAction }
  }
  if (!offer || offer.status !== 'open') return { error: T.msg.offerClosed }
  if (action === 'decline') {
    if (!(await patchOffer(offer.id, { status: 'declined' }))) return { error: T.msg.offerClosed }
    await notifyOwner(
      companyId,
      T.msg.ownerDeclinedTitle(offer.customer_name ?? offer.customer_phone ?? ''),
      '',
      '/wizyty/propozycje',
    )
    return { ok: true }
  }
  if (action === 'book' && start) {
    const free = await slotsForDay(companyId, offer.service_id, localDay(start), offer.resource_id)
    const slot = free.find(s => s.start === start)
    if (!slot) return { error: T.err.slotTaken }
    const r = await bookFromOffer(
      offer,
      slot,
      await serviceName(companyId, offer.service_id),
      'link',
      async (res, patch, kind) => {
        await patchOffer(offer.id, patch)
        const message =
          res.outcome === 'booked'
            ? await deliver(companyId, {
                kind,
                customer: offerCustomer(offer),
                text: res.reply,
                link: customerLink(offer.token),
                offerId: offer.id,
                appointmentId: res.appointmentId ?? null,
              })
            : null
        return { ...res, message }
      },
    )
    if (r.outcome === 'booked') return { ok: true, starts_at: start }
    return { error: r.outcome === 'closed' ? T.msg.offerClosed : T.err.slotTaken }
  }
  return { error: T.err.badAction }
}

export { isTime, sendConfirmation }
