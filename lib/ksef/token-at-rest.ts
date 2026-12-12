import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

/**
 * Tokeny sesji KSeF (access_token, refresh_token w ksef_integrations) zapisane w bazie tylko zaszyfrowane (AES-256-GCM).
 * Klucz z sekretu serwera, jak poświadczenia KSeF (lib/ksef/credentials.ts): KSEF_CREDENTIALS_KEY, inaczej
 * KSEF_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY (z osobną etykietą, więc to inny klucz niż sesji).
 * Stare wiersze zapisane jawnie są czytane jak dotąd i przy najbliższym odświeżeniu tokenu zapisują się zaszyfrowane.
 */

const PREFIX = 'kt1.'

function key(): Buffer {
  const secret =
    process.env.KSEF_CREDENTIALS_KEY || process.env.KSEF_ENCRYPTION_KEY || process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!secret) throw new Error('Brak sekretu serwera do szyfrowania tokenów KSeF')
  return createHash('sha256').update(`ksef-session-token:${secret}`).digest()
}

export function sealKsefToken(value: string | null | undefined): string | null {
  if (!value) return null
  if (value.startsWith(PREFIX)) return value
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const enc = Buffer.concat([c.update(value, 'utf8'), c.final()])
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url')
}

/** Odszyfrowany token; wiersz zapisany przed zmianą (jawnie) zwraca bez zmian; uszkodzony / innym kluczem → null (nowe logowanie). */
export function openKsefToken(value: string | null | undefined): string | null {
  if (!value) return null
  if (!value.startsWith(PREFIX)) return value
  try {
    const raw = Buffer.from(value.slice(PREFIX.length), 'base64url')
    const d = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12))
    d.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

type TokenRow = { access_token?: string | null; refresh_token?: string | null }

/** Wiersz z bazy → tokeny gotowe do użycia. */
export function openKsefTokens<T extends TokenRow>(row: T): T
export function openKsefTokens<T extends TokenRow>(row: T | null | undefined): T | null
export function openKsefTokens<T extends TokenRow>(row: T | null | undefined): T | null {
  if (!row) return null
  const out = { ...row }
  if ('access_token' in out) out.access_token = openKsefToken(out.access_token)
  if ('refresh_token' in out) out.refresh_token = openKsefToken(out.refresh_token)
  return out
}

/** Zmiana do zapisu → tokeny zaszyfrowane (pozostałe pola bez zmian). */
export function sealKsefTokens<T extends TokenRow>(patch: T): T {
  const out = { ...patch }
  if ('access_token' in out) out.access_token = sealKsefToken(out.access_token)
  if ('refresh_token' in out) out.refresh_token = sealKsefToken(out.refresh_token)
  return out
}
