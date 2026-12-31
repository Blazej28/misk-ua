import { createHash, timingSafeEqual } from 'crypto'

/**
 * Zadania okresowe (Vercel Cron) wysyłają nagłówek `Authorization: Bearer <CRON_SECRET>`.
 * Porównanie w stałym czasie (skróty SHA-256 o równej długości), brak sekretu = odmowa.
 *
 * Vercel Cron wywołuje zadania metodą GET, dlatego trasy /api/cron/* zmieniają dane przy GET. Nie są to
 * linki dla przeglądarki: bez nagłówka z CRON_SECRET odpowiadają 401, więc obcy link (CSRF) nic nie uruchomi.
 */
export function cronAuthorized(request: { headers: { get(name: string): string | null } }): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const got = request.headers.get('authorization') || ''
  const a = createHash('sha256').update(got).digest()
  const b = createHash('sha256').update(`Bearer ${secret}`).digest()
  return timingSafeEqual(a, b)
}
