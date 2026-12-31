import { createServiceRoleClient } from '@/lib/supabase/server'
import { sealMailSecret, unsealMailSecret } from '@/lib/mail/secret'
import { COUNTRY } from '@/lib/przechowalnia/country'
import { conflictsWith, eventRange, toGoogleEvent, zonedToDate, type CalEventInput, type GoogleEvent } from './core'
import {
  deleteGoogleEvent,
  GoogleCalError,
  insertGoogleEvent,
  listGoogleEvents,
  patchGoogleEvent,
  refreshGoogleToken,
  revokeGoogleToken,
} from './google'
import { GT } from './texts'

/**
 * Połączenie osoby z Kalendarzem Google (tabela calendar_connections, migracja „kalendarz-google”).
 * Tokeny tylko zaszyfrowane (ten sam klucz co Poczta), nigdy nie wracają do przeglądarki.
 * Plik identyczny w PL, SK i UA.
 */
export const TZ = COUNTRY.timeZone
export const LOCALE = COUNTRY.locale

export interface CalendarConnection {
  id: string
  user_id: string
  email: string | null
  calendar_id: string
  secret_sealed: string | null
  access_sealed: string | null
  token_expires_at: string | null
  booking_company_id: string | null
  booking_auto: boolean
  last_error: string | null
}

const COLS =
  'id, user_id, email, calendar_id, secret_sealed, access_sealed, token_expires_at, booking_company_id, booking_auto, last_error'
const db = () => createServiceRoleClient()

/** Brak tabeli (migracja jeszcze nie weszła) = brak połączenia, bez błędu na ekranie. */
const missingTable = (e: { code?: string; message?: string } | null) =>
  !!e &&
  (e.code === '42P01' ||
    e.code === 'PGRST205' ||
    (/calendar_connections/.test(e.message ?? '') && /exist|schema cache/i.test(e.message ?? '')))

export async function getConnection(userId: string): Promise<CalendarConnection | null> {
  const { data, error } = await db()
    .from('calendar_connections')
    .select(COLS)
    .eq('user_id', userId)
    .eq('provider', 'google')
    .maybeSingle()
  if (error) {
    if (missingTable(error)) return null
    throw new Error(error.message)
  }
  return (data as CalendarConnection | null) ?? null
}

export async function saveConnection(
  userId: string,
  t: { email: string | null; refresh: string | null; access: string; expiresAt: string },
): Promise<void> {
  const prev = await getConnection(userId)
  const row = {
    user_id: userId,
    provider: 'google',
    email: t.email,
    // Google nie zawsze oddaje token odświeżania – wtedy zostaje poprzedni
    secret_sealed: t.refresh ? sealMailSecret(t.refresh) : (prev?.secret_sealed ?? null),
    access_sealed: sealMailSecret(t.access),
    token_expires_at: t.expiresAt,
    last_error: null,
    updated_at: new Date().toISOString(),
  }
  const { error } = await db().from('calendar_connections').upsert(row, { onConflict: 'user_id,provider' })
  if (error) throw new Error(error.message)
}

export async function updateBookingSettings(
  userId: string,
  s: { companyId: string | null; auto: boolean },
): Promise<void> {
  const { error } = await db()
    .from('calendar_connections')
    .update({ booking_company_id: s.companyId, booking_auto: s.auto, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('provider', 'google')
  if (error) throw new Error(error.message)
}

export async function removeConnection(userId: string): Promise<void> {
  const c = await getConnection(userId)
  if (!c) return
  const token = unsealMailSecret(c.secret_sealed) ?? unsealMailSecret(c.access_sealed)
  if (token) await revokeGoogleToken(token)
  await db().from('calendar_connections').delete().eq('id', c.id)
}

/** Ważny token dostępu (odświeżany, gdy wygasa). Zgoda cofnięta w Google → last_error i błąd „expired”. */
export async function accessToken(c: CalendarConnection): Promise<string> {
  const cached = unsealMailSecret(c.access_sealed)
  if (cached && c.token_expires_at && Date.parse(c.token_expires_at) > Date.now() + 30_000) return cached
  const refresh = unsealMailSecret(c.secret_sealed)
  if (!refresh) throw new GoogleCalError(GT.expired, 401, 'expired')
  try {
    const t = await refreshGoogleToken(refresh)
    await db()
      .from('calendar_connections')
      .update({
        access_sealed: sealMailSecret(t.access_token),
        token_expires_at: t.expires_at,
        ...(t.refresh_token ? { secret_sealed: sealMailSecret(t.refresh_token) } : {}),
        last_error: null,
        last_used_at: new Date().toISOString(),
      })
      .eq('id', c.id)
    return t.access_token
  } catch (e) {
    if (e instanceof GoogleCalError && e.code === 'expired') {
      await db().from('calendar_connections').update({ last_error: GT.expired }).eq('id', c.id)
      throw new GoogleCalError(GT.expired, 401, 'expired')
    }
    throw e
  }
}

/** Zapis błędu przy połączeniu (pokazywany na ekranie integracji). */
export async function markError(c: CalendarConnection, e: unknown): Promise<void> {
  if (e instanceof GoogleCalError && e.code === 'expired') {
    await db().from('calendar_connections').update({ last_error: GT.expired }).eq('id', c.id)
  }
}

/** Wydarzenia osoby z przedziału dni (lokalnie, włącznie). */
export async function eventsBetween(
  c: CalendarConnection,
  fromDate: string,
  toDate: string,
  q?: string | null,
): Promise<GoogleEvent[]> {
  const token = await accessToken(c)
  const from = zonedToDate(fromDate, '00:00', TZ)
  const to = zonedToDate(toDate, '23:59', TZ)
  return (await listGoogleEvents(token, c.calendar_id, from, to, TZ, q)).filter(e => e.status !== 'cancelled')
}

/** Co jeszcze jest w kalendarzu w czasie tego spotkania (bez całodniowych). */
export async function conflictsFor(
  c: CalendarConnection,
  e: CalEventInput,
  skipId?: string | null,
): Promise<GoogleEvent[]> {
  if (e.allDay || !e.start) return []
  const range = eventRange(toGoogleEvent(e, TZ), TZ)
  if (!range) return []
  const token = await accessToken(c)
  const list = await listGoogleEvents(
    token,
    c.calendar_id,
    new Date(range.start.getTime() - 86400000),
    new Date(range.end.getTime() + 86400000),
    TZ,
  )
  return conflictsWith(list, range.start, range.end, TZ, skipId)
}

export async function addEvent(
  c: CalendarConnection,
  e: CalEventInput,
  extra?: Record<string, string>,
): Promise<GoogleEvent> {
  const token = await accessToken(c)
  return insertGoogleEvent(token, c.calendar_id, toGoogleEvent(e, TZ, { misk: '1', ...(extra ?? {}) }))
}

export async function moveEvent(c: CalendarConnection, eventId: string, e: CalEventInput): Promise<GoogleEvent> {
  const token = await accessToken(c)
  const body = toGoogleEvent(e, TZ)
  return patchGoogleEvent(token, c.calendar_id, eventId, {
    start: body.start,
    end: body.end,
    summary: body.summary,
    ...(body.location ? { location: body.location } : {}),
  })
}

export async function removeEvent(c: CalendarConnection, eventId: string): Promise<void> {
  const token = await accessToken(c)
  await deleteGoogleEvent(token, c.calendar_id, eventId)
}

export function calendarErrorText(e: unknown): { status: number; error: string; code: string | null } {
  if (e instanceof GoogleCalError) {
    if (e.code === 'expired') return { status: 409, error: GT.expired, code: 'expired' }
    return {
      status: e.status >= 400 && e.status < 600 ? e.status : 502,
      error: `${GT.errGoogle}: ${e.message}`,
      code: e.code,
    }
  }
  console.error('[kalendarz-google]', e)
  return { status: 500, error: GT.errGeneric, code: null }
}
