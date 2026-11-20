import crypto from 'crypto'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Serwerowa sesja SuperKsięgowej.
 *
 * Aplikacja nie używa Supabase Auth, tylko własnej tabeli `users`.
 * Do tej pory sesja istniała wyłącznie w localStorage przeglądarki, więc API nie
 * wiedziało, kto wysyła żądanie. Ten moduł wydaje podpisane ciasteczko HttpOnly
 * (HMAC-SHA256) przy logowaniu i pozwala trasom API sprawdzić użytkownika.
 *
 * Sekret: SESSION_SECRET (zalecane, min. 32 znaki). Jeśli go brak, sekret jest
 * wyprowadzany z SUPABASE_SERVICE_ROLE_KEY, żeby wdrożenie nie padło.
 */

export const SESSION_COOKIE = 'sk_session'

export type RememberOption = 'session' | '1d' | '30d'

export interface SessionPayload {
  uid: string
  role: string
  exp: number // unix ms
}

export interface SessionUser {
  id: string
  email: string
  name: string
  role: string
  phone?: string | null
  avatar?: string | null
  created_at?: string
  updated_at?: string
}

const DAY = 24 * 60 * 60 * 1000

export function rememberToMs(remember: RememberOption): number {
  switch (remember) {
    case '30d':
      return 30 * DAY
    case '1d':
      return DAY
    default:
      return 12 * 60 * 60 * 1000 // sesja przeglądarki, ale nie dłużej niż 12 h
  }
}

function getSecret(): string {
  const s = process.env.SESSION_SECRET
  if (s && s.length >= 16) return s
  const fallback = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!fallback) throw new Error('Brak SESSION_SECRET (i SUPABASE_SERVICE_ROLE_KEY)')
  return crypto.createHash('sha256').update('sk-session:' + fallback).digest('hex')
}

function b64url(buf: Buffer | string) {
  return Buffer.from(buf).toString('base64url')
}

export function signSession(payload: SessionPayload): string {
  const body = b64url(JSON.stringify(payload))
  const sig = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifySession(token: string | undefined | null): SessionPayload | null {
  if (!token) return null
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  const expected = crypto.createHmac('sha256', getSecret()).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload
    if (!payload.uid || typeof payload.exp !== 'number' || payload.exp < Date.now()) return null
    return payload
  } catch {
    return null
  }
}

/** Odczytuje sesję z ciasteczka bieżącego żądania. */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies()
  return verifySession(store.get(SESSION_COOKIE)?.value)
}

/** Zwraca użytkownika z bazy dla bieżącej sesji (bez hasha hasła). */
export async function getSessionUser(): Promise<SessionUser | null> {
  const session = await getSession()
  if (!session) return null
  const supabase = createServiceRoleClient()
  // select('*'), bo nie każda baza ma kolumny phone/avatar; hash usuwamy przed zwrotem
  const { data, error } = await supabase.from('users').select('*').eq('id', session.uid).maybeSingle()
  if (error) {
    console.error('[session] users query failed:', error.message)
    return null
  }
  if (!data) return null
  const u = data as Record<string, unknown>
  return {
    id: String(u.id),
    email: String(u.email ?? ''),
    name: String(u.name ?? ''),
    role: String(u.role ?? ''),
    phone: (u.phone as string) ?? null,
    avatar: ((u.avatar ?? u.avatar_url) as string) ?? null,
    created_at: u.created_at as string,
    updated_at: u.updated_at as string,
  }
}

/**
 * Zgodność wstecz: najpierw nasza sesja, potem (gdyby kiedyś włączono) Supabase Auth.
 * Zwraca obiekt z polem `id`, tak jak `supabase.auth.getUser()`.
 */
export async function getRequestUser(
  supabase?: { auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> } },
): Promise<{ id: string; role?: string } | null> {
  const session = await getSession()
  if (session) return { id: session.uid, role: session.role }
  if (supabase) {
    try {
      const { data } = await supabase.auth.getUser()
      if (data.user) return { id: data.user.id }
    } catch {
      /* brak sesji Supabase */
    }
  }
  return null
}

const GLOBAL_ROLES = new Set(['super_admin', 'accountant_admin'])

/** Czy użytkownik ma dostęp do firmy (rekord w company_users albo rola globalna). Firmy usunięte są pomijane. */
export async function hasCompanyAccess(userId: string, companyId: string, role?: string): Promise<boolean> {
  if (role && GLOBAL_ROLES.has(role)) return true
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('id, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .is('companies.deleted_at', null)
    .limit(1)
  return !!data && data.length > 0
}

/** Lista firm, do których użytkownik ma dostęp (null = wszystkie, dla ról globalnych). */
export async function accessibleCompanyIds(userId: string, role?: string): Promise<string[] | null> {
  if (role && GLOBAL_ROLES.has(role)) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('company_id, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  return (data ?? []).map((r: { company_id: string }) => r.company_id)
}

export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === 'true'
}
