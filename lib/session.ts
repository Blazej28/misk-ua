import { isWriteRequest } from '@/lib/auth/write-request'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView, effectivePermissions, type Permission, type ViewArea } from '@/lib/team'
import { PREVIEW_COOKIE, parsePreview } from '@/lib/auth/preview-as'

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

export { SESSION_COOKIE, signSession, verifySession } from '@/lib/auth/session-token'
export type { SessionPayload } from '@/lib/auth/session-token'
import { SESSION_COOKIE, sessionNotRevoked, verifySession, type SessionPayload } from '@/lib/auth/session-token'

export type RememberOption = 'session' | '1d' | '30d'

export interface SessionUser {
  id: string
  email: string
  name: string
  role: string
  phone?: string | null
  avatar?: string | null
  created_at?: string
  updated_at?: string
  /** Superadmin oglądający program „jako” tę osobę (lib/auth/preview-as.ts): kto naprawdę jest zalogowany. */
  previewBy?: { id: string; name: string; email: string }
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

/** Odczytuje sesję z ciasteczka bieżącego żądania. */
export async function getSession(): Promise<SessionPayload | null> {
  const store = await cookies()
  return verifySession(store.get(SESSION_COOKIE)?.value)
}

/**
 * Użytkownik, którego program „widzi” w tym żądaniu.
 * Zwykle to zalogowana osoba. Gdy superadmin włączył „Widok jako użytkownik” (ciasteczko z /api/nimda/podglad),
 * zwracamy wybraną osobę z polem previewBy: wtedy każda trasa liczy firmy, role i uprawnienia dokładnie jak u niej.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  const real = await getRealSessionUser()
  if (!real || real.role !== 'super_admin') return real
  let target: string | null = null
  try {
    target = parsePreview((await cookies()).get(PREVIEW_COOKIE)?.value)?.userId ?? null
  } catch {
    target = null
  }
  if (!target || target === real.id) return real
  const asUser = await loadUserById(target)
  // Drugiego superadmina nie „udajemy”: to nic by nie zawęziło
  if (!asUser || asUser.role === 'super_admin') return real
  return { ...asUser, previewBy: { id: real.id, name: real.name, email: real.email } }
}

/** Naprawdę zalogowana osoba (bez „Widoku jako”), np. do sterowania samym podglądem. */
export async function getRealSessionUser(): Promise<SessionUser | null> {
  const session = await getSession()
  if (!session) return null
  return loadUserById(session.uid, session)
}

/** Użytkownik z bazy (bez hasha hasła). Z `session`: null, gdy ten token unieważniono (zmiana hasła, wylogowanie innych urządzeń). */
async function loadUserById(id: string, session?: SessionPayload): Promise<SessionUser | null> {
  const supabase = createServiceRoleClient()
  // select('*'), bo nie każda baza ma kolumny phone/avatar; hash usuwamy przed zwrotem
  const { data, error } = await supabase.from('users').select('*').eq('id', id).maybeSingle()
  if (error) {
    console.error('[session] users query failed:', error.message)
    return null
  }
  if (!data) return null
  const u = data as Record<string, unknown>
  if (session && !sessionNotRevoked(session, u.sessions_valid_after as string | null | undefined)) return null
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
  void supabase
  // Zawsze z bazy: usunięte konto traci dostęp od razu, a rola jest aktualna
  // (wcześniej rola brana była z ciasteczka i obowiązywała do 30 dni po zmianie).
  const user = await getSessionUser()
  return user ? { id: user.id, role: user.role } : null
}

// Tylko superadmin widzi wszystkie firmy. „Administrator biura” (accountant_admin) NIE:
// aplikacja nie rozróżnia biur, więc ta rola dawała dostęp do firm wszystkich klientów platformy.
const GLOBAL_ROLES = new Set(['super_admin'])

/** Czy użytkownik ma dostęp do firmy (rekord w company_users albo rola globalna). Firmy usunięte są pomijane. */
export async function hasCompanyAccess(
  userId: string,
  companyId: string,
  role?: string,
  permission?: Permission,
  view?: ViewArea,
): Promise<boolean> {
  if (role && GLOBAL_ROLES.has(role)) return true
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('id, role, permissions, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .eq('company_id', companyId)
    .is('companies.deleted_at', null)
  const rows = (data ?? []) as { role: string; permissions: string[] | null }[]
  if (rows.length === 0) return false
  // „Tylko podgląd” nie zmienia danych (POST/PUT/PATCH/DELETE)
  const write = await isWriteRequest()
  return rows.some(r => {
    // Pracownik widzi tylko własne dokumenty; trasy z hasCompanyAccess tego nie zawężają
    if (r.role === 'employee' || (write && r.role === 'viewer')) return false
    const perms = effectivePermissions(r.role, r.permissions)
    if (permission && !perms.includes(permission)) return false
    // Obszar do podglądu, np. rola Kadry nie widzi faktur z KSeF
    if (view && !canView(r.role, perms, view)) return false
    return true
  })
}

/** Lista firm, do których użytkownik ma dostęp (null = wszystkie, dla ról globalnych). */
export async function accessibleCompanyIds(userId: string, role?: string): Promise<string[] | null> {
  if (role && GLOBAL_ROLES.has(role)) return null
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('company_users')
    .select('company_id, role, companies!inner(deleted_at)')
    .eq('user_id', userId)
    .is('companies.deleted_at', null)
  // Bez firm, w których osoba jest tylko „Pracownikiem” (widzi tam wyłącznie własne dokumenty), a przy zapisie bez „Tylko podgląd”
  const write = await isWriteRequest()
  return (data ?? []).filter((r: { role: string }) => r.role !== 'employee' && !(write && r.role === 'viewer')).map((r: { company_id: string }) => r.company_id)
}

export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === 'true'
}
