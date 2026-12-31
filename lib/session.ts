import { isWriteRequest } from '@/lib/auth/write-request'
import { isMissingTable } from '@/lib/db-missing'
import { cookies } from 'next/headers'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { canView, effectivePermissions, type Permission, type ViewArea } from '@/lib/team'
import { PREVIEW_COOKIE, parsePreview } from '@/lib/auth/preview-as'
import { SUPERADMIN_FALLBACK_ROLE, superAdminLockedWithout2fa } from '@/lib/auth/superadmin-2fa'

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
  /** Konto demo („Wypróbuj demo”) */
  is_demo?: boolean
  /** Superadmin oglądający program „jako” tę osobę (lib/auth/preview-as.ts): kto naprawdę jest zalogowany. */
  previewBy?: { id: string; name: string; email: string }
  /**
   * Konto superadmina bez weryfikacji dwuetapowej: do czasu włączenia 2FA działa jak zwykłe konto
   * (role !== 'super_admin'), żeby samo hasło nie dawało dostępu do wszystkich firm (lib/auth/superadmin-2fa.ts).
   */
  superAdminNeeds2fa?: boolean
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
    target = parsePreview((await cookies()).get(PREVIEW_COOKIE)?.value, { by: real.id })?.userId ?? null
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
  // select('*'), bo nie każda baza ma kolumny phone/avatar; hash usuwamy przed zwrotem.
  // Równolegle: czy ta sesja (sid) nie została zakończona przyciskiem „Wyloguj” – wtedy skradziony token też przestaje działać.
  const [{ data, error }, loggedOut] = await Promise.all([
    supabase.from('users').select('*').eq('id', id).maybeSingle(),
    session?.sid ? sessionLoggedOut(session.sid, id) : Promise.resolve(false),
  ])
  if (error) {
    console.error('[session] users query failed:', error.message)
    return null
  }
  if (!data || loggedOut) return null
  const u = data as Record<string, unknown>
  if (session && !sessionNotRevoked(session, u.sessions_valid_after as string | null | undefined)) return null
  const role = String(u.role ?? '')
  const needs2fa = superAdminLockedWithout2fa(role, u)
  return {
    id: String(u.id),
    email: String(u.email ?? ''),
    name: String(u.name ?? ''),
    role: needs2fa ? SUPERADMIN_FALLBACK_ROLE : role,
    ...(needs2fa ? { superAdminNeeds2fa: true } : {}),
    phone: (u.phone as string) ?? null,
    is_demo: u.is_demo === true,
    avatar: ((u.avatar ?? u.avatar_url) as string) ?? null,
    created_at: u.created_at as string,
    updated_at: u.updated_at as string,
  }
}

/** Bezczynność, po której sesja wygasa (bez odświeżenia strony w tym czasie), domyślnie 7 dni; MISK_SESSION_IDLE_DAYS. */
export function sessionIdleMs(): number {
  const days = Number(process.env.MISK_SESSION_IDLE_DAYS)
  return (Number.isFinite(days) && days > 0 ? days : 7) * 86_400_000
}

/** Czy sesja jest bezczynna dłużej niż limit: ostatnia aktywność (heartbeat co ok. 2 min) albo chwila logowania. */
export function sessionIdleExpired(
  row: { last_seen_at?: string | null; created_at?: string | null },
  now = Date.now(),
): boolean {
  const last = Date.parse(row.last_seen_at ?? row.created_at ?? '')
  return Number.isFinite(last) && now - last > sessionIdleMs()
}

/**
 * Sesja zakończona „Wyloguj” (user_login_events.logged_out_at) albo wygasła po bezczynności (sessionIdleMs):
 * „Zapamiętaj mnie na 30 dni” nie trzyma porzuconej sesji przez cały miesiąc.
 * Błąd bazy: jedna ponowna próba, a potem sesja nie przechodzi w tym żądaniu (audyt P4-03): inaczej awaria tej tabeli
 * otwierałaby wylogowane i porzucone sesje. Ciasteczko zostaje, więc następne żądanie działa. Brak tabeli = nie blokujemy.
 */
async function sessionLoggedOut(sid: string, userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(sid)) return false
  let why = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { data, error } = await createServiceRoleClient()
        .from('user_login_events')
        .select('logged_out_at, last_seen_at, created_at')
        .eq('id', sid)
        .eq('user_id', userId)
        .maybeSingle()
      if (!error) return !!data && (!!data.logged_out_at || sessionIdleExpired(data))
      if (isMissingTable(error)) return false
      why = error.message
    } catch (e) {
      why = (e as Error).message
    }
  }
  console.error('[session] nie wiadomo, czy sesja jest wylogowana:', why)
  return true
}

/**
 * Zgodność wstecz: najpierw nasza sesja, potem (gdyby kiedyś włączono) Supabase Auth.
 * Zwraca obiekt z polem `id`, tak jak `supabase.auth.getUser()`.
 */
export async function getRequestUser(supabase?: {
  auth: { getUser: () => Promise<{ data: { user: { id: string } | null } }> }
}): Promise<{ id: string; role?: string } | null> {
  void supabase
  // Zawsze z bazy: usunięte konto traci dostęp od razu, a rola jest aktualna
  // (wcześniej rola brana była z ciasteczka i obowiązywała do 30 dni po zmianie).
  const user = await getSessionUser()
  return user ? { id: user.id, role: user.role } : null
}

// Tylko superadmin widzi wszystkie firmy. „Administrator biura” (accountant_admin) NIE:
// aplikacja nie rozróżnia biur, więc ta rola dawała dostęp do firm wszystkich klientów platformy.
const GLOBAL_ROLES = new Set(['super_admin'])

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
  return (data ?? [])
    .filter((r: { role: string }) => r.role !== 'employee' && !(write && r.role === 'viewer'))
    .map((r: { company_id: string }) => r.company_id)
}

export function isDemoMode(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_MODE === 'true'
}
