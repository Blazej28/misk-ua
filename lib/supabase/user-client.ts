import { createHmac } from 'node:crypto'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { piiFetch } from '@/lib/security/pii-at-rest'
import { SERVER_AUTH } from '@/lib/supabase/server-auth'

/**
 * Odczyt z tokenem użytkownika (przegląd architektury J-01): druga linia obrony w bazie.
 *
 * Trasa i tak sprawdza dostęp strażnikiem (requireCompanyAccess/guardCompany). Ten klient dokłada do tego RLS:
 * łączy się rolą `authenticated` z krótkim tokenem (5 min) podpisanym sekretem JWT projektu, a polityki
 * `misk_user_read` (migracja 396) wpuszczają tylko wiersze firm tej osoby. Pominięty `.eq('company_id')`
 * albo pomyłka w strażniku nie pokaże wtedy cudzych danych.
 *
 * Wyłącznik: MISK_USER_RLS=0. Bez SUPABASE_JWT_SECRET klient działa jak dawniej (service role).
 * Gdy baza odrzuci token (np. zmiana sekretu JWT), withUserRead ponawia odczyt kluczem service role
 * i zapisuje „[rls]” w logach – nic nie przestaje działać. Brak uprawnień roli (42501 / permission denied)
 * NIE wraca do service role (audyt B-12): taki błąd znaczy, że baza świadomie odmówiła, więc odczyt kończy się
 * błędem zamiast po cichu wyłączać drugą linię obrony.
 * Tabele czytane tym klientem muszą mieć grant i politykę w migracji (test bazy izolacja-firm pilnuje listy).
 */

export const USER_TOKEN_TTL_S = 300

export function userReadEnabled(): boolean {
  return (
    process.env.MISK_USER_RLS !== '0' &&
    !!process.env.SUPABASE_JWT_SECRET &&
    !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')

/** Token roli authenticated z identyfikatorem osoby (claim misk_uid), HS256. */
export function signUserToken(userId: string, secret: string, nowMs = Date.now()): string {
  const iat = Math.floor(nowMs / 1000)
  const head = b64({ alg: 'HS256', typ: 'JWT' })
  const body = b64({
    role: 'authenticated',
    aud: 'authenticated',
    iss: 'misk',
    misk_uid: userId,
    iat,
    exp: iat + USER_TOKEN_TTL_S,
  })
  const sig = createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url')
  return `${head}.${body}.${sig}`
}

/** Klient bazy w imieniu osoby (RLS). Bez konfiguracji – klient service role. */
export function createUserReadClient(user: { id: string }): SupabaseClient {
  if (!userReadEnabled()) return createServiceRoleClient()
  const token = signUserToken(user.id, process.env.SUPABASE_JWT_SECRET!)
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    global: { headers: { Authorization: `Bearer ${token}` }, fetch: (input, init) => piiFetch(input, init, fetch) },
    auth: SERVER_AUTH,
  })
}

/** Błąd tokenu (nie: brak uprawnień ani brak wierszy) – wtedy wracamy do service role. */
export function isUserTokenProblem(message: string): boolean {
  if (isPermissionProblem(message)) return false
  return /JWT|JWS|PGRST30[0-9]|invalid signature|No suitable key/i.test(message)
}

/** Baza odmówiła roli authenticated (brak grantu lub polityki) – bez zapasu na service role. */
export function isPermissionProblem(message: string): boolean {
  return /permission denied|42501/i.test(message)
}

/**
 * Odczyt przez klienta użytkownika z zapasem: problem z tokenem albo uprawnieniami = ten sam odczyt
 * kluczem service role i wpis „[rls]” w logach. Inne błędy przechodzą dalej.
 */
export async function withUserRead<T>(user: { id: string }, read: (db: SupabaseClient) => Promise<T>): Promise<T> {
  if (!userReadEnabled()) return read(createServiceRoleClient())
  try {
    return await read(createUserReadClient(user))
  } catch (e) {
    const message = `${(e as { code?: string })?.code ?? ''} ${(e as Error)?.message ?? ''}`
    if (!isUserTokenProblem(message)) {
      if (isPermissionProblem(message))
        console.error('[rls] odmowa uprawnień dla tokenu użytkownika –', message.slice(0, 200))
      throw e
    }
    console.error('[rls] odczyt z tokenem użytkownika odrzucony, zapas: service role –', message.slice(0, 200))
    return read(createServiceRoleClient())
  }
}
