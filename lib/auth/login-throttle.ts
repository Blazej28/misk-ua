import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Limit nieudanych logowań wspólny dla wszystkich instancji serwera (tabela auth_login_failures).
 *
 * Wcześniej licznik był tylko w pamięci jednej instancji Vercel: przy wielu instancjach i zmianie
 * adresu IP można było zgadywać hasło bez końca. Teraz liczymy w bazie:
 *  - na konto (e-mail): najwyżej EMAIL_MAX nieudanych prób w oknie WINDOW_MS,
 *  - na adres IP: najwyżej IP_MAX nieudanych prób w oknie (zgadywanie wielu kont z jednego adresu).
 * E-mail i IP zapisujemy wyłącznie jako skrót (SHA-256 z solą), nie wprost.
 * Gdy tabeli jeszcze nie ma (przed migracją) albo baza nie odpowiada, nie blokujemy logowania.
 */

export const WINDOW_MS = 15 * 60 * 1000
export const EMAIL_MAX = 10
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
    const [byEmail, byIp] = await Promise.all([
      db.from(TABLE).select('id', { count: 'exact', head: true }).eq('email_hash', loginKeyHash('email', email)).gte('created_at', since),
      ip === 'unknown'
        ? Promise.resolve({ count: 0, error: null })
        : db.from(TABLE).select('id', { count: 'exact', head: true }).eq('ip_hash', loginKeyHash('ip', ip)).gte('created_at', since),
    ])
    if (byEmail.error || byIp.error) return false
    return (byEmail.count ?? 0) >= EMAIL_MAX || (byIp.count ?? 0) >= IP_MAX
  } catch {
    return false
  }
}

/** Zapisuje nieudaną próbę (i co jakiś czas sprząta wpisy starsze niż doba). */
export async function recordLoginFailure(email: string, ip: string): Promise<void> {
  try {
    const db = createServiceRoleClient()
    await db.from(TABLE).insert({ email_hash: loginKeyHash('email', email), ip_hash: loginKeyHash('ip', ip) })
    if (Math.random() < 0.02) {
      await db.from(TABLE).delete().lt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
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
