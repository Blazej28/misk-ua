import { makeSealer } from '@/lib/security/data-key'

/**
 * Szyfrowanie identyfikatora sesji banku (AES-256-GCM). Klucz: MISK_DATA_KEY (zalecany), inaczej
 * ENABLE_BANKING_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY, z osobną domeną klucza.
 * Odczyt próbuje wszystkich tych sekretów (lib/security/data-key.ts), więc dodanie nowego klucza nie psuje starych sesji.
 */
export const bankSessionSealer = makeSealer({
  label: 'enable-banking-session',
  legacy: ['ENABLE_BANKING_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania sesji banku',
})

export function seal(plain: string): string {
  return bankSessionSealer.seal(plain)
}

export function unseal(sealed: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Nieznany format zaszyfrowanej sesji banku')
  return bankSessionSealer.open(sealed)
}
