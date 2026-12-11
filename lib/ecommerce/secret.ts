import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto'

/**
 * Szyfrowanie tokenów i kluczy sprzedaży internetowej (Allegro, PayPal…) – AES-256-GCM.
 * Klucz z sekretu serwera: SHOP_ENCRYPTION_KEY (opcjonalny), inaczej SESSION_SECRET albo SUPABASE_SERVICE_ROLE_KEY
 * z osobną domeną klucza, więc nie trzeba dodawać zmiennej.
 */
function key(): Buffer {
  const secret = process.env.SHOP_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Немає секрету сервера для шифрування ключів')
  return createHash('sha256').update(`shop-token:${secret}`).digest()
}

export function seal(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return `v1.${Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')}`
}

export function unseal(sealed: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Невідомий формат зашифрованого ключа')
  const raw = Buffer.from(sealed.slice(3), 'base64url')
  const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}

/** Podpis parametru state w OAuth (firma + użytkownik + czas), żeby nikt nie podpiął swojego konta do cudzej firmy. */
export function signState(payload: Record<string, unknown>): string {
  const body = Buffer.from(JSON.stringify({ ...payload, t: Date.now() })).toString('base64url')
  const mac = createHmac('sha256', key()).update(`state:${body}`).digest('base64url')
  return `${body}.${mac}`
}

export function verifyState<T extends Record<string, unknown>>(state: string, maxAgeMs = 30 * 60_000): T | null {
  const [body, mac] = state.split('.')
  if (!body || !mac) return null
  const good = Buffer.from(createHmac('sha256', key()).update(`state:${body}`).digest('base64url'))
  const got = Buffer.from(mac)
  if (good.length !== got.length || !timingSafeEqual(good, got)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { t: number }
    if (!p.t || Date.now() - p.t > maxAgeMs) return null
    return p
  } catch {
    return null
  }
}
