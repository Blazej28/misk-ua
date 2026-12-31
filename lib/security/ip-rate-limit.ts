import { createHash } from 'crypto'
import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Limit zapytań z jednego adresu IP dla tras dostępnych bez logowania (np. wyszukiwanie firmy po NIP w rejestracji).
 * Licznik w bazie (tabela api_rate_hits), więc działa przy wielu instancjach serwera. Adres IP zapisujemy tylko jako skrót.
 *
 * Awaria bazy (audyt SEC-27): limit nie znika, tylko liczy go pamięć tego procesu z tym samym progiem i oknem. Nikt, kto
 * mieści się w limicie, nie jest więc blokowany (logowanie, kody, płatności działają dalej), a zgadywanie i zalewanie
 * żądaniami ma granicę. Przy kilku instancjach serwera limit jest wtedy luźniejszy (osobno w każdej). Gdzie każde
 * żądanie bez logowania kosztuje (publiczne pytania do AI), wołający podaje { onDbError: 'block' }: bez wspólnego
 * licznika takie żądanie jest odrzucane.
 */

export interface RateLimitOptions {
  /** Co przy awarii bazy: licznik w pamięci (domyślnie) albo odmowa. */
  onDbError?: 'memory' | 'block'
}

/** Zapasowy licznik na czas awarii bazy: skrót klucza → czasy trafień; najwyżej MEMORY_KEYS kluczy. */
const memoryHits = new Map<string, number[]>()
const MEMORY_KEYS = 5_000

function limitedWithoutDb(key: string, max: number, windowMs: number, why: string, opts: RateLimitOptions): boolean {
  console.error('[rate-limit] licznik w bazie nie działa:', why)
  if (opts.onDbError === 'block') return true
  const now = Date.now()
  const hits = (memoryHits.get(key) ?? []).filter(t => t > now - windowMs)
  const limited = hits.length >= max
  // Jak w bazie: odrzucone trafienie nie przedłuża blokady
  if (!limited) hits.push(now)
  memoryHits.delete(key)
  memoryHits.set(key, hits)
  // Najdawniej używany klucz wypada pierwszy – seria różnych adresów nie zajmie całej pamięci
  if (memoryHits.size > MEMORY_KEYS) memoryHits.delete(memoryHits.keys().next().value as string)
  return limited
}

const TABLE = 'api_rate_hits'

// Sól do skrótu adresu IP (nie klucz szyfrowania): na produkcji zawsze jest SESSION_SECRET; stała wartość
// zostaje tylko dla testów i środowiska lokalnego – wtedy skrót nadal nie zawiera jawnego adresu IP.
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
  return keyRateLimited(bucket, ip, max, windowMs)
}

/**
 * Ten sam licznik dla dowolnego klucza (np. id osoby przy płatnych funkcjach AI); w bazie tylko skrót klucza.
 * true = limit przekroczony. Każde wywołanie liczy się jako jedno trafienie.
 */
export async function keyRateLimited(
  bucket: string,
  rawKey: string,
  max: number,
  windowMs: number,
  opts: RateLimitOptions = {},
): Promise<boolean> {
  if (!rawKey) return false
  const key = rateKeyHash(bucket, rawKey)
  const withoutDb = (why?: string) => limitedWithoutDb(key, max, windowMs, why ?? 'brak odpowiedzi', opts)
  try {
    const db = createServiceRoleClient()
    const since = new Date(Date.now() - windowMs).toISOString()
    // Najpierw dopisujemy trafienie, potem liczymy (z nim): „policz, potem dopisz” przepuszczało całą równoległą
    // serię żądań (każde widziało licznik poniżej limitu) – np. zgadywanie obecnego hasła (test).
    // Odrzucone trafienie usuwamy, więc odmowy nie przedłużają blokady (jak dotąd); przechodzi najwyżej `max`.
    const { data: hit, error: insErr } = await db.from(TABLE).insert({ bucket, key_hash: key }).select('id').single()
    if (insErr || !hit) return withoutDb(insErr?.message)
    const { count, error } = await db
      .from(TABLE)
      .select('id', { count: 'exact', head: true })
      .eq('bucket', bucket)
      .eq('key_hash', key)
      .gte('created_at', since)
    if (error) return withoutDb(error.message)
    if ((count ?? 0) > max) {
      await db.from(TABLE).delete().eq('id', hit.id)
      return true
    }
    if (Math.random() < 0.02)
      await db
        .from(TABLE)
        .delete()
        .lt('created_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
    return false
  } catch (e) {
    return withoutDb((e as Error)?.message)
  }
}

/** Zeruje licznik klucza (np. po potwierdzeniu tożsamości kodem z e-maila). */
export async function clearRateKey(bucket: string, rawKey: string): Promise<void> {
  const key = rateKeyHash(bucket, rawKey)
  memoryHits.delete(key)
  try {
    await createServiceRoleClient().from(TABLE).delete().eq('bucket', bucket).eq('key_hash', key)
  } catch {
    // brak bazy: wpisy wygasną po oknie limitu
  }
}

/**
 * Limit żądań zapisujących na publicznych linkach z tokenem (podpis, oświadczenie, prośba o termin, skan):
 * link ma tylko adresat, ale i on nie może wysyłać setek żądań (przegląd 15.12, G-13).
 */
export function publicLinkLimited(kind: string, token: string, headers: Headers, max = 30): Promise<boolean> {
  return ipRateLimited(`pub:${kind}:${token.slice(0, 128)}`, headers, max, 60 * 60 * 1000)
}
