import { makeSealer } from '@/lib/security/data-key'

/**
 * Tokeny sesji KSeF (access_token, refresh_token w ksef_integrations) zapisane w bazie tylko zaszyfrowane (AES-256-GCM).
 * Klucz jak poświadczenia KSeF (lib/ksef/credentials.ts): MISK_DATA_KEY, inaczej KSEF_CREDENTIALS_KEY / KSEF_ENCRYPTION_KEY /
 * SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY (z osobną etykietą, więc to inny klucz niż sesji).
 * Stare wiersze zapisane jawnie są czytane jak dotąd i przy najbliższym odświeżeniu tokenu zapisują się zaszyfrowane.
 */

const PREFIX = 'kt1.'

export const ksefTokenSealer = makeSealer({
  label: 'ksef-session-token',
  legacy: ['KSEF_CREDENTIALS_KEY', 'KSEF_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: PREFIX,
  missing: 'Brak sekretu serwera do szyfrowania tokenów KSeF',
})

export function sealKsefToken(value: string | null | undefined): string | null {
  if (!value) return null
  if (value.startsWith(PREFIX)) return value
  return ksefTokenSealer.seal(value)
}

/** Odszyfrowany token; wiersz zapisany przed zmianą (jawnie) zwraca bez zmian; uszkodzony / innym kluczem → null (nowe logowanie). */
export function openKsefToken(value: string | null | undefined): string | null {
  if (!value) return null
  if (!value.startsWith(PREFIX)) return value
  try {
    return ksefTokenSealer.open(value)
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
