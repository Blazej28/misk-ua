import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

/**
 * Klucze szyfrowania danych w bazie (AES-256-GCM) – jedno miejsce dla wszystkich modułów.
 *
 * Zapis: MISK_DATA_KEY (osobny klucz tylko do danych, zalecany), a gdy go brak – dotychczasowy łańcuch modułu
 * (np. KSEF_CREDENTIALS_KEY → KSEF_ENCRYPTION_KEY → SESSION_SECRET → SUPABASE_SERVICE_ROLE_KEY).
 * Odczyt: próbuje po kolei MISK_DATA_KEY, MISK_DATA_KEY_OLD i wszystkich sekretów z łańcucha, więc dane zapisane
 * starym kluczem nadal się odczytują. Dzięki temu można:
 *  1. dodać MISK_DATA_KEY – nowe zapisy idą nowym kluczem, stare dalej działają,
 *  2. przeszyfrować stare wiersze (/nimda/klucze-szyfrowania → „Przeszyfruj”),
 *  3. dopiero potem zmienić SESSION_SECRET / klucz Supabase bez utraty danych.
 * Każdy moduł ma swoją etykietę (domenę klucza), więc z jednego sekretu powstają różne klucze.
 */

export const DATA_KEY_ENV = 'MISK_DATA_KEY'
export const DATA_KEY_OLD_ENV = 'MISK_DATA_KEY_OLD'

function envValue(name: string): string | null {
  const v = process.env[name]
  return v && v.trim() ? v : null
}

/** Sekrety w kolejności: najpierw klucz do zapisu, potem wszystkie, którymi mogły być zapisane stare dane. */
export function secretChain(legacy: readonly string[]): string[] {
  const out: string[] = []
  for (const name of [DATA_KEY_ENV, ...legacy, DATA_KEY_OLD_ENV]) {
    const v = envValue(name)
    if (v && !out.includes(v)) out.push(v)
  }
  return out
}

function derive(label: string, secret: string): Buffer {
  return createHash('sha256').update(`${label}:${secret}`).digest()
}

/** Klucz do zapisu (pierwszy z łańcucha). */
export function writeKey(
  label: string,
  legacy: readonly string[],
  missing = 'Brak sekretu serwera do szyfrowania',
): Buffer {
  const [first] = secretChain(legacy)
  if (!first) throw new Error(missing)
  return derive(label, first)
}

/** Wszystkie klucze, którymi mogą być zapisane dane (do odczytu). */
export function readKeys(label: string, legacy: readonly string[]): Buffer[] {
  return secretChain(legacy).map(s => derive(label, s))
}

/** iv(12) | tag(16) | szyfrogram */
export function gcmSeal(key: Buffer, plain: string): Buffer {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), enc])
}

function gcmOpenOne(key: Buffer, raw: Buffer): string {
  const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
  d.setAuthTag(raw.subarray(12, 28))
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
}

/** Odszyfrowanie dowolnym z kluczy; `index` = który klucz pasował (0 = bieżący klucz zapisu). Rzuca, gdy żaden. */
export function gcmOpenAny(keys: readonly Buffer[], raw: Buffer): { plain: string; index: number } {
  if (!keys.length) throw new Error('Brak sekretu serwera do odszyfrowania')
  let last: unknown = null
  for (let i = 0; i < keys.length; i++) {
    try {
      return { plain: gcmOpenOne(keys[i], raw), index: i }
    } catch (e) {
      last = e
    }
  }
  throw last instanceof Error ? last : new Error('Nie udało się odszyfrować')
}

/** Wygodna para dla formatu `<prefiks><base64url>` używanego w bazie (v1., kt1.). */
export function makeSealer(opts: { label: string; legacy: readonly string[]; prefix: string; missing?: string }) {
  const { label, legacy, prefix } = opts
  return {
    seal(plain: string): string {
      return prefix + gcmSeal(writeKey(label, legacy, opts.missing), plain).toString('base64url')
    },
    /** Rzuca, gdy zły format albo żaden klucz nie pasuje. */
    open(sealed: string): string {
      if (!sealed.startsWith(prefix)) throw new Error('Nieznany format zaszyfrowanych danych')
      return gcmOpenAny(readKeys(label, legacy), Buffer.from(sealed.slice(prefix.length), 'base64url')).plain
    },
    /** true, gdy wartość jest zapisana bieżącym kluczem zapisu (nie trzeba przeszyfrowywać). */
    isCurrent(sealed: string): boolean {
      if (!sealed.startsWith(prefix)) return false
      try {
        return gcmOpenAny(readKeys(label, legacy), Buffer.from(sealed.slice(prefix.length), 'base64url')).index === 0
      } catch {
        return false
      }
    },
  }
}

export type Sealer = ReturnType<typeof makeSealer>
