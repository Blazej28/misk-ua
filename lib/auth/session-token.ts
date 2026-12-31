import crypto from 'crypto'

/**
 * Podpisywanie i sprawdzanie tokenu sesji (ciasteczko sk_session).
 * Czysty moduł bez next/headers i bez bazy, żeby mógł go używać także proxy.ts.
 */

export const SESSION_COOKIE = 'sk_session'
/** Prawdziwa sesja czekająca, gdy osoba zalogowana weszła w demo (lib/demo/linked.ts). */
export const DEMO_RETURN_COOKIE = 'sk_demo_return'
/** Sesja właściciela firmy demo czekająca, gdy ogląda on „Panel mojej księgowej” (lib/demo/accountant-view.ts). */
export const DEMO_OWNER_COOKIE = 'sk_demo_owner'

export interface SessionPayload {
  uid: string
  role: string
  exp: number // unix ms
  /** Konto demo: nic nie wychodzi na zewnątrz (e-mail, SMS, WhatsApp, KSeF), patrz lib/demo/guard.ts */
  demo?: boolean
  /** Id wiersza w user_login_events (historia logowań, lib/auth/login-history.ts) */
  sid?: string
  /** Kiedy wydano token (unix ms). Token starszy niż users.sessions_valid_after jest nieważny (zmiana hasła, „Wyloguj inne urządzenia”). */
  iat?: number
}

let missingSecretLogged = false

/**
 * Klucz do podpisywania sesji: SESSION_SECRET (min. 16 znaków). Bez niego – zapasowo skrót klucza service role
 * (podglądy Vercel bez własnego sekretu; usunięcie zapasu wylogowałoby ich użytkowników). Na produkcji brak
 * SESSION_SECRET to błąd konfiguracji – głośno w logu (raz na proces), ale bez zatrzymania aplikacji (audyt C-09).
 */
export function getSessionSecret(): string {
  const s = process.env.SESSION_SECRET
  if (s && s.length >= 16) return s
  if (process.env.VERCEL_ENV === 'production' && !missingSecretLogged) {
    missingSecretLogged = true
    console.error(
      '[session] BŁĄD KONFIGURACJI: brak SESSION_SECRET (min. 16 znaków) na produkcji – sesje podpisuje zapasowy klucz z SUPABASE_SERVICE_ROLE_KEY. Ustaw SESSION_SECRET w Vercel.',
    )
  }
  const fallback = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!fallback) throw new Error('Brak SESSION_SECRET (i SUPABASE_SERVICE_ROLE_KEY)')
  return crypto
    .createHash('sha256')
    .update('sk-session:' + fallback)
    .digest('hex')
}

/**
 * Klucze do sprawdzania sesji: bieżący, a w czasie rotacji także SESSION_SECRET_OLD (min. 16 znaków).
 * Rotacja: stary klucz → SESSION_SECRET_OLD, nowy → SESSION_SECRET; nowe sesje podpisuje tylko bieżący klucz,
 * dotychczasowe działają do wygaśnięcia. Po czasie życia sesji SESSION_SECRET_OLD można usunąć.
 */
export function getSessionVerifySecrets(): string[] {
  const current = getSessionSecret()
  const old = process.env.SESSION_SECRET_OLD
  return old && old.length >= 16 && old !== current ? [current, old] : [current]
}

function signatureMatches(body: string, sig: string, key: string): boolean {
  const expected = crypto.createHmac('sha256', key).update(body).digest('base64url')
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

export function signSession(payload: SessionPayload, secret = getSessionSecret()): string {
  const body = Buffer.from(JSON.stringify({ iat: Date.now(), ...payload })).toString('base64url')
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifySession(
  token: string | undefined | null,
  secret?: string,
  now = Date.now(),
): SessionPayload | null {
  if (!token) return null
  const [body, sig, extra] = token.split('.')
  if (!body || !sig || extra !== undefined) return null
  let keys: string[]
  try {
    keys = secret !== undefined ? [secret] : getSessionVerifySecrets()
  } catch {
    return null
  }
  if (!keys.some(key => signatureMatches(body, sig, key))) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload
    if (!payload.uid || typeof payload.exp !== 'number' || payload.exp < now) return null
    return payload
  } catch {
    return null
  }
}

/**
 * Czy token nie został unieważniony: users.sessions_valid_after ustawia zmiana hasła i „Wyloguj inne urządzenia”.
 * Token bez iat (wydany przed tą zmianą) traktujemy jak wydany dawno.
 */
export function sessionNotRevoked(
  payload: Pick<SessionPayload, 'iat'>,
  validAfter: string | null | undefined,
): boolean {
  if (!validAfter) return true
  const t = Date.parse(validAfter)
  if (!Number.isFinite(t)) return true
  return (payload.iat ?? 0) >= t
}
