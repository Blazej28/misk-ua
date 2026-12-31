import { assertNoRecoveryWrite, isRecoveryMode } from '@/lib/kopie/tryb-odtworzenia'
import type { GoogleEvent } from './core'

/**
 * Google Calendar API (logowanie OAuth, bez hasła w MiSK). Plik identyczny w PL, SK i UA.
 *
 * Konfiguracja (Google Cloud Console → APIs & Services):
 *  - włączone „Google Calendar API”,
 *  - ekran zgody OAuth z zakresem .../auth/calendar.events (zakres „wrażliwy” – do publicznego użycia Google musi zatwierdzić aplikację;
 *    do tego czasu działa tylko dla osób dodanych jako „Test users”, a zgoda wygasa po 7 dniach),
 *  - klient OAuth „Web application” z adresem zwrotnym https://<domena>/api/kalendarz-google/callback,
 *  - env: GOOGLE_CALENDAR_CLIENT_ID, GOOGLE_CALENDAR_CLIENT_SECRET, opcjonalnie GOOGLE_CALENDAR_REDIRECT_ORIGIN.
 * Zmienne wchodzą do produkcji dopiero z nowym buildem (Vercel czyta env przy deployu).
 */
export const GOOGLE_SCOPES = 'openid email https://www.googleapis.com/auth/calendar.events'
const API = 'https://www.googleapis.com/calendar/v3'

export const googleConfigured = () =>
  !!process.env.GOOGLE_CALENDAR_CLIENT_ID && !!process.env.GOOGLE_CALENDAR_CLIENT_SECRET
export const googleRedirectUri = (origin: string) =>
  `${process.env.GOOGLE_CALENDAR_REDIRECT_ORIGIN || origin}/api/kalendarz-google/callback`

export class GoogleCalError extends Error {
  constructor(
    message: string,
    public status = 502,
    public code: 'expired' | 'denied' | 'other' = 'other',
  ) {
    super(message)
  }
}

export function googleAuthorizeUrl(redirectUri: string, state: string, loginHint?: string | null): string {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  u.searchParams.set('client_id', process.env.GOOGLE_CALENDAR_CLIENT_ID!)
  u.searchParams.set('redirect_uri', redirectUri)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('scope', GOOGLE_SCOPES)
  u.searchParams.set('access_type', 'offline')
  // „consent” – Google zawsze odda token odświeżania (także przy ponownym połączeniu)
  u.searchParams.set('prompt', 'consent select_account')
  u.searchParams.set('include_granted_scopes', 'true')
  u.searchParams.set('state', state)
  if (loginHint) u.searchParams.set('login_hint', loginHint)
  return u.toString()
}

export interface GoogleTokens {
  access_token: string
  refresh_token: string | null
  expires_at: string
  email: string | null
  scope: string
}

/** E-mail z id_token (przychodzi bezpośrednio z serwera tokenów Google przez HTTPS, więc bez sprawdzania podpisu). */
function emailFromIdToken(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null
  try {
    const p = JSON.parse(Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as { email?: string }
    return typeof p.email === 'string' ? p.email.toLowerCase() : null
  } catch {
    return null
  }
}

async function tokenRequest(body: Record<string, string>): Promise<GoogleTokens> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CALENDAR_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET!,
      ...body,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  const j = (await res.json().catch(() => ({}))) as {
    access_token?: string
    refresh_token?: string
    expires_in?: number
    id_token?: string
    scope?: string
    error?: string
    error_description?: string
  }
  if (!res.ok || !j.access_token) {
    if (j.error === 'invalid_grant') throw new GoogleCalError('expired', 401, 'expired')
    throw new GoogleCalError(`${j.error_description ?? j.error ?? res.status}`.slice(0, 200), 502)
  }
  return {
    access_token: j.access_token,
    refresh_token: j.refresh_token ?? null,
    expires_at: new Date(Date.now() + Math.max(60, (j.expires_in ?? 3600) - 120) * 1000).toISOString(),
    email: emailFromIdToken(j.id_token),
    scope: j.scope ?? '',
  }
}

export const exchangeGoogleCode = (code: string, redirectUri: string) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: redirectUri })
export const refreshGoogleToken = (refreshToken: string) =>
  tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken })

/** Cofnięcie zgody w Google przy „Odłącz” (błąd nie blokuje odłączenia). */
export async function revokeGoogleToken(token: string): Promise<void> {
  if (isRecoveryMode()) return
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
    method: 'POST',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined)
}

async function api<T>(
  accessToken: string,
  path: string,
  init?: RequestInit & { query?: Record<string, string> },
): Promise<T> {
  assertNoRecoveryWrite(init?.method)
  const u = new URL(`${API}${path}`)
  for (const [k, v] of Object.entries(init?.query ?? {})) u.searchParams.set(k, v)
  const res = await fetch(u, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 204 || (init?.method === 'DELETE' && res.ok)) return undefined as T
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; status?: string } }
  if (!res.ok) {
    if (res.status === 401) throw new GoogleCalError('expired', 401, 'expired')
    if (res.status === 403) throw new GoogleCalError(j.error?.message?.slice(0, 200) || 'forbidden', 403, 'denied')
    if (res.status === 404 || res.status === 410) throw new GoogleCalError('not found', res.status)
    throw new GoogleCalError(j.error?.message?.slice(0, 200) || `HTTP ${res.status}`, 502)
  }
  return j
}

const cal = (calendarId: string) => `/calendars/${encodeURIComponent(calendarId || 'primary')}`

/** Wydarzenia z przedziału (powtarzające się rozwinięte), najwyżej 250. */
export async function listGoogleEvents(
  accessToken: string,
  calendarId: string,
  from: Date,
  to: Date,
  timeZone: string,
  q?: string | null,
): Promise<GoogleEvent[]> {
  const j = await api<{ items?: GoogleEvent[] }>(accessToken, `${cal(calendarId)}/events`, {
    query: {
      timeMin: from.toISOString(),
      timeMax: to.toISOString(),
      singleEvents: 'true',
      orderBy: 'startTime',
      maxResults: '250',
      timeZone,
      ...(q ? { q: q.slice(0, 100) } : {}),
    },
  })
  return j.items ?? []
}

export const insertGoogleEvent = (accessToken: string, calendarId: string, body: GoogleEvent) =>
  api<GoogleEvent>(accessToken, `${cal(calendarId)}/events`, { method: 'POST', body: JSON.stringify(body) })

export const patchGoogleEvent = (accessToken: string, calendarId: string, eventId: string, body: GoogleEvent) =>
  api<GoogleEvent>(accessToken, `${cal(calendarId)}/events/${encodeURIComponent(eventId)}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })

export async function deleteGoogleEvent(accessToken: string, calendarId: string, eventId: string): Promise<void> {
  try {
    await api<void>(accessToken, `${cal(calendarId)}/events/${encodeURIComponent(eventId)}`, { method: 'DELETE' })
  } catch (e) {
    // już usunięte w Google – to też sukces
    if (e instanceof GoogleCalError && (e.status === 404 || e.status === 410)) return
    throw e
  }
}
