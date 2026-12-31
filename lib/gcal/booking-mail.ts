import { createServiceRoleClient } from '@/lib/supabase/server'
import { bookingKey, cleanEventInput, zonedToDate, type CalEventInput } from './core'
import { readBookingMail, type BookingMail } from './extract'
import { GoogleCalError } from './google'
import { addEvent, markError, moveEvent, removeEvent, TZ, type CalendarConnection } from './store'
import { GT } from './texts'

/**
 * Maile systemu rezerwacji (np. Booksy) przekazane na adres MiSK firmy → wizyta w Kalendarzu Google osób,
 * które to włączyły (Integracje → „Kalendarz Google” → „Maile rezerwacji z firmy”).
 * Nowa wizyta = nowe wydarzenie, zmiana terminu = przesunięcie tego samego wydarzenia, odwołanie = usunięcie.
 * Ten sam mail drugi raz niczego nie dubluje (calendar_imported_events). Plik identyczny w PL, SK i UA.
 */
const db = () => createServiceRoleClient()

/** Czy mail wygląda na powiadomienie systemu rezerwacji (tani filtr przed AI). */
export function looksLikeBookingMail(from: string, subject: string, body: string | null | undefined): boolean {
  const head = `${from}\n${subject}\n${(body ?? '').slice(0, 4000)}`
  return /booksy/i.test(head)
}

export const bookingSourceName = (from: string, body: string | null | undefined) =>
  /booksy/i.test(`${from} ${(body ?? '').slice(0, 4000)}`) ? 'Booksy' : GT.bookingSourceGeneric

interface ImportedRow {
  id: string
  source_key: string
  google_event_id: string | null
  client_name: string | null
  starts_at: string | null
  status: string
}

function eventFor(b: BookingMail, sourceName: string): CalEventInput | null {
  const title = [b.client, b.service].filter(Boolean).join(' – ') || `${GT.bookingNew} (${sourceName})`
  const r = cleanEventInput({
    title,
    date: b.date,
    start: b.start,
    end: b.end,
    allDay: false,
    location: b.place,
    description: [
      b.phone ? `${GT.phone}: ${b.phone}` : null,
      b.staff ? `${b.staff}` : null,
      b.bookingId ? `${GT.bookingNo}: ${b.bookingId}` : null,
      GT.bookingFromNote(sourceName),
    ]
      .filter(Boolean)
      .join('\n'),
  })
  return r.ok ? r.event : null
}

const keyForNew = (b: BookingMail) =>
  bookingKey({ bookingId: b.bookingId }) ??
  (bookingKey({ client: b.client, service: b.service })
    ? `${bookingKey({ client: b.client, service: b.service })}|${b.date}T${b.start}`
    : null)

/** Wizyta wpisana wcześniej: po numerze rezerwacji, a bez niego po kliencie (i dawnym terminie, jeśli jest w mailu). */
async function findImported(
  c: CalendarConnection,
  b: BookingMail,
  whenHint: { date: string | null; start: string | null },
): Promise<ImportedRow | null> {
  const idKey = bookingKey({ bookingId: b.bookingId })
  if (idKey) {
    const { data } = await db()
      .from('calendar_imported_events')
      .select('id, source_key, google_event_id, client_name, starts_at, status')
      .eq('connection_id', c.id)
      .eq('source', 'booking')
      .eq('source_key', idKey)
      .maybeSingle()
    if (data) return data as ImportedRow
  }
  const clientKey = bookingKey({ client: b.client })
  if (!clientKey) return null
  const { data } = await db()
    .from('calendar_imported_events')
    .select('id, source_key, google_event_id, client_name, starts_at, status')
    .eq('connection_id', c.id)
    .eq('source', 'booking')
    .eq('status', 'active')
    .gte('starts_at', new Date(Date.now() - 86400000).toISOString())
    .order('starts_at', { ascending: true })
    .limit(500)
  const same = ((data ?? []) as ImportedRow[]).filter(r => bookingKey({ client: r.client_name }) === clientKey)
  if (!same.length) return null
  if (whenHint.date) {
    const at = whenHint.start ? zonedToDate(whenHint.date, whenHint.start, TZ).getTime() : null
    const hit = same.find(r =>
      at !== null ? r.starts_at && Date.parse(r.starts_at) === at : r.starts_at?.startsWith(whenHint.date!),
    )
    if (hit) return hit
  }
  // bez dawnego terminu: najbliższa wizyta tego klienta
  return same[0]
}

/** Jedna osoba (jej kalendarz): zapis zmiany. Zwraca opis do notatki przy mailu albo null. */
async function applyTo(
  c: CalendarConnection,
  b: BookingMail,
  sourceName: string,
  logId: string,
): Promise<string | null> {
  const ev = eventFor(b, sourceName)
  const startsAt = ev?.start ? zonedToDate(ev.date, ev.start, TZ).toISOString() : null
  if (b.kind === 'cancelled') {
    const row = await findImported(c, b, { date: b.date ?? b.oldDate, start: b.start ?? b.oldStart })
    if (!row || row.status === 'cancelled') return null
    if (row.google_event_id) await removeEvent(c, row.google_event_id)
    await db()
      .from('calendar_imported_events')
      .update({ status: 'cancelled', email_log_id: logId, updated_at: new Date().toISOString() })
      .eq('id', row.id)
    return `${GT.bookingCancelled}: ${b.client ?? ''}`.trim()
  }
  if (!ev || !startsAt) return null
  if (b.kind === 'moved') {
    const row = await findImported(c, b, { date: b.oldDate, start: b.oldStart })
    if (row?.google_event_id && row.status === 'active') {
      try {
        await moveEvent(c, row.google_event_id, ev)
        const newKey = row.source_key.startsWith('id:') ? row.source_key : (keyForNew(b) ?? row.source_key)
        await db()
          .from('calendar_imported_events')
          .update({
            starts_at: startsAt,
            source_key: newKey,
            title: ev.title,
            email_log_id: logId,
            updated_at: new Date().toISOString(),
          })
          .eq('id', row.id)
        return `${GT.bookingMoved}: ${ev.title}, ${ev.date} ${ev.start}`
      } catch (e) {
        // wydarzenie usunięte ręcznie w Google – wpisujemy wizytę od nowa
        if (!(e instanceof GoogleCalError && (e.status === 404 || e.status === 410))) throw e
      }
    }
  }
  // nowa wizyta (albo przesunięcie wizyty, której jeszcze nie było w kalendarzu)
  const key = keyForNew(b)
  if (!key) return null
  const { data: existing } = await db()
    .from('calendar_imported_events')
    .select('id, status')
    .eq('connection_id', c.id)
    .eq('source', 'booking')
    .eq('source_key', key)
    .maybeSingle()
  if (existing && existing.status === 'active') return null
  const created = await addEvent(c, ev, { misk_source: 'booking' })
  const row = {
    connection_id: c.id,
    source: 'booking',
    source_key: key,
    google_event_id: created.id ?? null,
    client_name: b.client,
    title: ev.title,
    starts_at: startsAt,
    status: 'active',
    email_log_id: logId,
    updated_at: new Date().toISOString(),
  }
  const { error } = await db()
    .from('calendar_imported_events')
    .upsert(row, { onConflict: 'connection_id,source,source_key' })
  if (error) console.error('[kalendarz-google] booking row', error.message)
  return `${GT.bookingNew}: ${ev.title}, ${ev.date} ${ev.start}`
}

/**
 * Wywoływane przy mailu na adres MiSK firmy. Zwraca handled=true, gdy wizyta trafiła do czyjegoś kalendarza
 * (mail można wtedy oznaczyć jako załatwiony automatycznie).
 */
export async function handleBookingEmail(o: {
  companyId: string
  logId: string
  fromEmail: string
  subject: string
  body: string | null
}): Promise<{ handled: boolean; userIds: string[]; notes: string[] }> {
  const none = { handled: false, userIds: [], notes: [] }
  if (!o.body || !looksLikeBookingMail(o.fromEmail, o.subject, o.body)) return none
  const { data, error } = await db()
    .from('calendar_connections')
    .select(
      'id, user_id, email, calendar_id, secret_sealed, access_sealed, token_expires_at, booking_company_id, booking_auto, last_error',
    )
    .eq('booking_company_id', o.companyId)
    .eq('booking_auto', true)
  if (error || !data?.length) return none
  // Tylko osoby, które nadal są w firmie i mają dostęp do maili z adresu MiSK (okno „Kto ma dostęp”) – G-2
  const { miskInboxPeople } = await import('@/lib/mail/misk-inbox')
  const allowedUsers = new Set((await miskInboxPeople(o.companyId)).filter(p => p.allowed).map(p => p.user_id))
  const conns = data.filter(c => allowedUsers.has(String(c.user_id)))
  if (!conns.length) return none
  const b = await readBookingMail({ subject: o.subject, from: o.fromEmail, text: o.body })
  if (!b || b.kind === 'other') return none
  const sourceName = bookingSourceName(o.fromEmail, o.body)
  const notes: string[] = []
  const userIds: string[] = []
  for (const c of conns as CalendarConnection[]) {
    try {
      const note = await applyTo(c, b, sourceName, o.logId)
      if (note) {
        notes.push(`📅 ${note}${c.email ? ` (${c.email})` : ''}`)
        userIds.push(String(c.user_id))
      }
    } catch (e) {
      await markError(c, e)
      notes.push(`❌ ${GT.name}${c.email ? ` ${c.email}` : ''}: ${(e as Error).message.slice(0, 160)}`)
    }
  }
  return { handled: userIds.length > 0, userIds, notes }
}
