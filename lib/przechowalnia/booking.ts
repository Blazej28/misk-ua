import { fmtDateTime } from './country'
import { addDays, freeSlots, localToUtc, normPlate, str, todayLocal } from './core'
import { db, getSettings, overlaps, SET_LIST_COLUMNS } from './server'
import { T } from './texts'
import { safeErrorText } from '@/lib/security/safe-error'

/** Link klienta (/o/<token>): status kompletów, wizyty, wolne terminy i prośba o termin. */

export async function customerByToken(token: string) {
  if (!/^[0-9a-f]{20,64}$/i.test(token)) return null
  const { data } = await db()
    .from('tire_customers')
    .select('id, company_id, name, archived, booking_token, created_at')
    .eq('booking_token', token)
    .maybeSingle()
  if (!data || data.archived || !(await linkStillUsed(data))) return null
  return data
}

/** Tyle dni od ostatniej wizyty (albo dodania klienta) działa link, gdy klient nie ma już opon w przechowalni. */
export const LINK_IDLE_DAYS = 400

/**
 * Link klienta nie działa wiecznie (audyt P6-04): po odebraniu opon i ponad roku bez wizyty wygasa. Nowa wizyta albo
 * komplet wpisany przez firmę włącza ten sam link z powrotem.
 */
async function linkStillUsed(c: { id: string; created_at: string }): Promise<boolean> {
  const since = new Date(Date.now() - LINK_IDLE_DAYS * 86_400_000).toISOString()
  if (c.created_at >= since) return true
  const [sets, visits] = await Promise.all([
    db().from('tire_sets').select('id').eq('customer_id', c.id).eq('status', 'stored').limit(1),
    db().from('tire_appointments').select('id').eq('customer_id', c.id).gte('starts_at', since).limit(1),
  ])
  if (sets.error ?? visits.error) throw new Error((sets.error ?? visits.error)!.message)
  return !!sets.data?.length || !!visits.data?.length
}

export async function publicView(token: string, date?: string | null) {
  const c = await customerByToken(token)
  if (!c) return null
  const d = db()
  const settings = await getSettings(c.company_id)
  const [company, sets, appts] = await Promise.all([
    d.from('companies').select('*').eq('id', c.company_id).maybeSingle(),
    d.from('tire_sets').select(SET_LIST_COLUMNS).eq('customer_id', c.id).eq('status', 'stored'),
    d
      .from('tire_appointments')
      .select('id, starts_at, kind, status')
      .eq('customer_id', c.id)
      .gte('starts_at', new Date().toISOString())
      .neq('status', 'cancelled')
      .order('starts_at'),
  ])
  const today = todayLocal()
  const days = settings.booking_enabled
    ? Array.from({ length: 21 }, (_, i) => addDays(today, i)).filter(x =>
        settings.booking_hours.days.includes(new Date(`${x}T12:00:00Z`).getUTCDay()),
      )
    : []
  let slots: string[] = []
  if (settings.booking_enabled && date && days.includes(date)) {
    const from = localToUtc(date, '00:00')!
    const { data: taken } = await d
      .from('tire_appointments')
      .select('starts_at, duration_min, status')
      .eq('company_id', c.company_id)
      .gte('starts_at', new Date(Date.parse(from) - 8 * 3600000).toISOString())
      .lt('starts_at', new Date(Date.parse(from) + 32 * 3600000).toISOString())
    slots = freeSlots(date, settings.booking_hours, taken ?? [])
  }
  const { data: vehicles } = await d.from('tire_vehicles').select('plate').eq('customer_id', c.id)
  return {
    company: company.data ? companyContact(company.data as Record<string, unknown>) : null,
    customer: { name: c.name },
    sets: (sets.data ?? []).map(s => ({
      number: s.number,
      season: s.season,
      size: s.size,
      brand: s.brand,
      quantity: s.quantity,
      storage_until: s.storage_until,
      needs_replacement: s.needs_replacement,
    })),
    appointments: appts.data ?? [],
    booking_enabled: settings.booking_enabled,
    days,
    slots,
    plates: (vehicles ?? []).map(v => v.plate),
  }
}

export async function publicBook(
  token: string,
  body: Record<string, unknown>,
): Promise<{ ok: true } | { error: string }> {
  const c = await customerByToken(token)
  if (!c) return { error: T.public.notFound }
  const settings = await getSettings(c.company_id)
  if (!settings.booking_enabled) return { error: T.public.bookingOff }
  const date = String(body.date ?? '')
  const time = String(body.time ?? '')
  const startsAt = localToUtc(date, time)
  if (!startsAt) return { error: T.err.badDate }
  const d = db()
  // nie więcej niż 3 otwarte prośby klienta (ochrona przed nadużyciem linku)
  const { count } = await d
    .from('tire_appointments')
    .select('id', { count: 'exact', head: true })
    .eq('customer_id', c.id)
    .eq('status', 'requested')
  if ((count ?? 0) >= 3) return { error: T.err.tooMany }
  const { data: taken } = await d
    .from('tire_appointments')
    .select('starts_at, duration_min, status')
    .eq('company_id', c.company_id)
    .gte('starts_at', new Date(Date.parse(startsAt) - 24 * 3600000).toISOString())
    .lt('starts_at', new Date(Date.parse(startsAt) + 24 * 3600000).toISOString())
  if (
    !freeSlots(date, settings.booking_hours, taken ?? []).includes(time) ||
    (await overlaps(c.company_id, startsAt, settings.booking_hours.slot))
  )
    return { error: T.err.slotTaken }
  const plate = normPlate(body.plate) || null
  const { data: set } = await d
    .from('tire_sets')
    .select('id')
    .eq('customer_id', c.id)
    .eq('status', 'stored')
    .limit(1)
    .maybeSingle()
  const { error } = await d.from('tire_appointments').insert({
    company_id: c.company_id,
    customer_id: c.id,
    set_id: set?.id ?? null,
    plate,
    contact_name: c.name,
    starts_at: startsAt,
    duration_min: settings.booking_hours.slot,
    kind: 'swap',
    status: 'requested',
    source: 'client',
    notes: str(body.notes, 500),
  })
  if (error) return { error: safeErrorText(error.message) }
  await d.from('client_notifications').insert({
    company_id: c.company_id,
    title: T.msg.ownerBookingTitle(c.name),
    body: T.msg.ownerBookingBody(fmtDateTime(startsAt), plate ?? ''),
    type: 'tire_booking',
    status: 'unread',
    metadata: { customer_id: c.id, link: '/przechowalnia/kalendarz' },
  })
  return { ok: true }
}

/** Kontakt firmy dla klienta (tylko nazwa, telefon, e-mail i adres – bez innych danych firmy). */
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
