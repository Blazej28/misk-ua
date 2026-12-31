import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Limit nieudanych logowań wspólny dla wszystkich instancji serwera (tabela auth_login_failures).
 *
 * Wcześniej licznik był tylko w pamięci jednej instancji Vercel: przy wielu instancjach i zmianie
 * adresu IP można było zgadywać hasło bez końca. Teraz liczymy w bazie:
 *  - na konto z jednego adresu IP: najwyżej EMAIL_MAX nieudanych prób w oknie WINDOW_MS (obcy, który wpisuje
 *    złe hasło do cudzego konta, blokuje tylko siebie – właściciel z innego adresu dalej się zaloguje),
 *  - na konto ze wszystkich adresów: najwyżej EMAIL_GLOBAL_MAX (zgadywanie z wielu adresów naraz),
 *  - na adres IP: najwyżej IP_MAX nieudanych prób w oknie (zgadywanie wielu kont z jednego adresu).
 * E-mail i IP zapisujemy wyłącznie jako skrót (SHA-256 z solą), nie wprost.
 * Gdy tabeli jeszcze nie ma (przed migracją) albo baza nie odpowiada, nie blokujemy logowania.
 */

export const WINDOW_MS = 15 * 60 * 1000
export const EMAIL_MAX = 10
export const EMAIL_GLOBAL_MAX = 100
export const IP_MAX = 50

const TABLE = 'auth_login_failures'

function salt(): string {
  return process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'misk-login'
}

export function loginKeyHash(kind: 'email' | 'ip', value: string): string {
  return createHash('sha256').update(`${salt()}:login:${kind}:${value.trim().toLowerCase()}`).digest('hex').slice(0, 40)
}

/** Adres IP klienta (Vercel ustawia x-real-ip / x-forwarded-for). */
export function loginClientIp(headers: Headers): string {
  return headers.get('x-real-ip')?.trim() || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}

/** true = za dużo nieudanych prób dla tego konta albo adresu (odpowiedź 429). */
export async function loginBlocked(email: string, ip: string, now = Date.now()): Promise<boolean> {
  try {
    const db = createServiceRoleClient()
    const since = new Date(now - WINDOW_MS).toISOString()
    const emailHash = loginKeyHash('email', email)
    const [byEmail, byEmailIp, byIp] = await Promise.all([
      db.from(TABLE).select('id', { count: 'exact', head: true }).eq('email_hash', emailHash).gte('created_at', since),
      db
        .from(TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('email_hash', emailHash)
        .eq('ip_hash', loginKeyHash('ip', ip))
        .gte('created_at', since),
      ip === 'unknown'
        ? Promise.resolve({ count: 0, error: null })
        : db
            .from(TABLE)
            .select('id', { count: 'exact', head: true })
            .eq('ip_hash', loginKeyHash('ip', ip))
            .gte('created_at', since),
    ])
    if (byEmail.error || byEmailIp.error || byIp.error) return false
    return (
      (byEmailIp.count ?? 0) >= EMAIL_MAX || (byEmail.count ?? 0) >= EMAIL_GLOBAL_MAX || (byIp.count ?? 0) >= IP_MAX
    )
  } catch {
    return false
  }
}

/**
 * Rezerwacja próby logowania PRZED sprawdzeniem hasła: wpis próby, potem liczenie razem z nim.
 * Dawniej „sprawdź → bcrypt → zapisz” przepuszczało dowolnie wiele równoległych prób (30 przy limicie 10),
 * bo żadna nie widziała jeszcze zapisu innych. Teraz k-ta zapisana próba widzi co najmniej k wpisów.
 * Wynik: blocked = za dużo prób (wpis rezerwacji jest wtedy usuwany), id = wpis do zwolnienia, gdy próba
 * nie okaże się nieudana (udane logowanie czyści wszystkie wpisy konta, brak kodu 2FA zwalnia ten jeden).
 * Gdy tabeli nie ma albo baza nie odpowiada: { blocked: false, id: null } – logowania nie blokujemy.
 */
export async function reserveLoginAttempt(
  email: string,
  ip: string,
  now = Date.now(),
): Promise<{ blocked: boolean; id: number | null }> {
  try {
    const db = createServiceRoleClient()
    const emailHash = loginKeyHash('email', email)
    const ipHash = loginKeyHash('ip', ip)
    const { data, error } = await db
      .from(TABLE)
      .insert({ email_hash: emailHash, ip_hash: ipHash })
      .select('id')
      .single()
    if (error || !data) return { blocked: false, id: null }
    const id = (data as { id: number }).id
    const since = new Date(now - WINDOW_MS).toISOString()
    const [byEmail, byEmailIp, byIp] = await Promise.all([
      db.from(TABLE).select('id', { count: 'exact', head: true }).eq('email_hash', emailHash).gte('created_at', since),
      db
        .from(TABLE)
        .select('id', { count: 'exact', head: true })
        .eq('email_hash', emailHash)
        .eq('ip_hash', ipHash)
        .gte('created_at', since),
      ip === 'unknown'
        ? Promise.resolve({ count: 0, error: null })
        : db.from(TABLE).select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since),
    ])
    if (byEmail.error || byEmailIp.error || byIp.error) return { blocked: false, id }
    // Liczniki obejmują własny wpis: zablokowana jest próba ponad limit (jak dawniej przy >= przed zapisem)
    const blocked =
      (byEmailIp.count ?? 0) > EMAIL_MAX || (byEmail.count ?? 0) > EMAIL_GLOBAL_MAX || (byIp.count ?? 0) > IP_MAX
    if (blocked) {
      await releaseLoginAttempt(id)
      return { blocked: true, id: null }
    }
    return { blocked: false, id }
  } catch {
    return { blocked: false, id: null }
  }
}

/** Zwalnia rezerwację próby, która nie była nieudanym logowaniem (blokada, brak kodu 2FA, błąd serwera). */
export async function releaseLoginAttempt(id: number | null): Promise<void> {
  if (id == null) return
  try {
    await createServiceRoleClient().from(TABLE).delete().eq('id', id)
  } catch {
    // brak bazy: wpis wygaśnie sam po oknie WINDOW_MS
  }
}

/** Zapisuje nieudaną próbę (i co jakiś czas sprząta wpisy starsze niż doba). */
export async function recordLoginFailure(email: string, ip: string): Promise<void> {
  try {
    const db = createServiceRoleClient()
    await db.from(TABLE).insert({ email_hash: loginKeyHash('email', email), ip_hash: loginKeyHash('ip', ip) })
    if (Math.random() < 0.02) {
      await db
        .from(TABLE)
        .delete()
        .lt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    }
  } catch {
    // brak tabeli / błąd bazy: logowanie działa dalej (zostaje limit w pamięci instancji)
  }
}

/** Udane logowanie zeruje licznik tego konta. */
export async function clearLoginFailures(email: string): Promise<void> {
  try {
    await createServiceRoleClient().from(TABLE).delete().eq('email_hash', loginKeyHash('email', email))
  } catch {
    // jak wyżej
  }
}
