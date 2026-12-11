import { createCipheriv, createDecipheriv, createHash, randomBytes, createHmac, timingSafeEqual } from 'crypto'

/**
 * Szyfrowanie haseł i tokenów skrzynek pocztowych (AES-256-GCM).
 * Klucz: MAIL_ENCRYPTION_KEY (opcjonalny), inaczej SESSION_SECRET albo SUPABASE_SERVICE_ROLE_KEY – z osobną domeną klucza.
 * Hasła i tokeny nigdy nie wracają do przeglądarki.
 */
function secret(): string {
  const s = process.env.MAIL_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('Brak sekretu serwera do szyfrowania haseł poczty')
  return s
}
const key = () => createHash('sha256').update(`mail-account-secret:${secret()}`).digest()

export function sealMailSecret(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')}`
}

export function unsealMailSecret(sealed: string | null | undefined): string | null {
  if (!sealed || !sealed.startsWith('v1.')) return null
  try {
    const raw = Buffer.from(sealed.slice(3), 'base64url')
    const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Podpisany parametr state logowania Microsoft: kto zaczął i kiedy (ważny 15 minut). */
export function signOAuthState(payload: { uid: string; acc?: string | null; priv?: boolean; co?: string | null }): string {
  const body = Buffer.from(JSON.stringify({ ...payload, t: Date.now(), n: randomBytes(8).toString('hex') })).toString('base64url')
  const sig = createHmac('sha256', `mail-oauth-state:${secret()}`).update(body).digest('base64url')
  return `${body}.${sig}`
}

export function verifyOAuthState(state: string | null): { uid: string; acc?: string | null; priv?: boolean; co?: string | null } | null {
  if (!state || !state.includes('.')) return null
  const [body, sig] = state.split('.')
  const want = createHmac('sha256', `mail-oauth-state:${secret()}`).update(body).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { uid: string; acc?: string | null; priv?: boolean; co?: string | null; t: number }
    if (!p.uid || Date.now() - p.t > 15 * 60 * 1000) return null
    return p
  } catch {
    return null
  }
}
