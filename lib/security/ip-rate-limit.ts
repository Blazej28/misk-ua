import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Limit zapytań z jednego adresu IP dla tras dostępnych bez logowania (np. wyszukiwanie firmy po NIP w rejestracji).
 * Licznik w bazie (tabela api_rate_hits), więc działa przy wielu instancjach serwera. Adres IP zapisujemy tylko jako skrót.
 * Gdy tabeli nie ma albo baza nie odpowiada, nie blokujemy (jak limit logowań w lib/auth/login-throttle.ts).
 */

const TABLE = 'api_rate_hits'

function salt(): string {
  return process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'misk-rate'
}

export function rateKeyHash(bucket: string, ip: string): string {
  return createHash('sha256').update(`${salt()}:rate:${bucket}:${ip.trim().toLowerCase()}`).digest('hex').slice(0, 40)
}

/** Adres klienta. Na Vercelu x-real-ip ustawia platforma (klient nie może go podmienić). */
export function requestIp(headers: Headers): string {
  return headers.get('x-real-ip')?.trim() || headers.get('x-forwarded-for')?.split(',')[0]?.trim() || ''
}

/** true = ten adres przekroczył limit (odpowiedz 429). Każde wywołanie liczy się jako jedno trafienie. */
export async function ipRateLimited(bucket: string, headers: Headers, max: number, windowMs: number): Promise<boolean> {
  const ip = requestIp(headers)
  if (!ip) return false
  try {
    const db = createServiceRoleClient()
    const key = rateKeyHash(bucket, ip)
    const since = new Date(Date.now() - windowMs).toISOString()
    const { count, error } = await db.from(TABLE).select('id', { count: 'exact', head: true }).eq('bucket', bucket).eq('key_hash', key).gte('created_at', since)
    if (error) return false
    if ((count ?? 0) >= max) return true
    await db.from(TABLE).insert({ bucket, key_hash: key })
    if (Math.random() < 0.02) await db.from(TABLE).delete().lt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    return false
  } catch {
    return false
  }
}
