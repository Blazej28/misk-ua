import { createHash, createHmac, timingSafeEqual } from 'crypto'
import { makeSealer } from '@/lib/security/data-key'

/**
 * Szyfrowanie tokenów i kluczy sprzedaży internetowej (Allegro, PayPal…) – AES-256-GCM.
 * Klucz: MISK_DATA_KEY (zalecany), inaczej SHOP_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY,
 * z osobną domeną klucza; odczyt próbuje wszystkich (lib/security/data-key.ts).
 */
export const shopSealer = makeSealer({
  label: 'shop-token',
  legacy: ['SHOP_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Немає секрету сервера для шифрування ключів',
})

/** Klucz podpisu state OAuth (krótko żyjący) – jak dotąd z sekretu sesji. */
function key(): Buffer {
  const secret = process.env.SHOP_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Немає секрету сервера для шифрування ключів')
  return createHash('sha256').update(`shop-token:${secret}`).digest()
}

export function seal(plain: string): string {
  return shopSealer.seal(plain)
}

export function unseal(sealed: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Невідомий формат зашифрованого ключа')
  return shopSealer.open(sealed)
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
