import { createHmac, randomBytes, timingSafeEqual } from 'crypto'
import { makeSealer } from '@/lib/security/data-key'

/**
 * Szyfrowanie haseł i tokenów skrzynek pocztowych (AES-256-GCM).
 * Klucz: MISK_DATA_KEY (zalecany), inaczej MAIL_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY – z osobną
 * domeną klucza; odczyt próbuje wszystkich (lib/security/data-key.ts). Podpis state OAuth zostaje na sekrecie sesji.
 * Hasła i tokeny nigdy nie wracają do przeglądarki.
 */
function secret(): string {
  const s = process.env.MAIL_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('Brak sekretu serwera do szyfrowania haseł poczty')
  return s
}
export const mailSealer = makeSealer({
  label: 'mail-account-secret',
  legacy: ['MAIL_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania haseł poczty',
})

export function sealMailSecret(plain: string): string {
  return mailSealer.seal(plain)
}

export function unsealMailSecret(sealed: string | null | undefined): string | null {
  if (!sealed || !sealed.startsWith('v1.')) return null
  try {
    return mailSealer.open(sealed)
  } catch {
    return null
  }
}

/** Podpisany parametr state logowania Microsoft: kto zaczął i kiedy (ważny 15 minut). */
export function signOAuthState(payload: {
  uid: string
  acc?: string | null
  priv?: boolean
  co?: string | null
}): string {
  const body = Buffer.from(JSON.stringify({ ...payload, t: Date.now(), n: randomBytes(8).toString('hex') })).toString(
    'base64url',
  )
  const sig = createHmac('sha256', `mail-oauth-state:${secret()}`).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyOAuthState(
  state: string | null,
): { uid: string; acc?: string | null; priv?: boolean; co?: string | null } | null {
  if (!state || !state.includes('.')) return null
  const [body, sig] = state.split('.')
  const want = createHmac('sha256', `mail-oauth-state:${secret()}`).update(body).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      uid: string
      acc?: string | null
      priv?: boolean
      co?: string | null
      t: number
    }
    if (!p.uid || Date.now() - p.t > 15 * 60 * 1000) return null
    return p
  } catch {
    return null
  }
}
