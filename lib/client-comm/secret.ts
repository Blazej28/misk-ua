import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

/**
 * Szyfrowanie tokenów dostępowych firm (Meta, Twilio, SMSAPI) – AES-256-GCM.
 * Klucz z sekretu serwera: CLIENT_COMM_ENCRYPTION_KEY (opcjonalny), inaczej SESSION_SECRET albo
 * SUPABASE_SERVICE_ROLE_KEY – z osobną domeną klucza. Tokeny nigdy nie wracają do przeglądarki.
 */
function key(): Buffer {
  const secret = process.env.CLIENT_COMM_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Brak sekretu serwera do szyfrowania tokenów komunikacji')
  return createHash('sha256').update(`client-comm-token:${secret}`).digest()
}

export function sealToken(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')}`
}

export function unsealToken(sealed: string | null | undefined): string | null {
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
