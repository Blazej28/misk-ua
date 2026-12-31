import { makeSealer } from '@/lib/security/data-key'

/**
 * Szyfrowanie „Drugiego klucza (MD5)” PayU (AES-256-GCM). Klucz: MISK_DATA_KEY (zalecany), inaczej
 * PAYU_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY – z osobną domeną klucza; odczyt próbuje wszystkich.
 */
export const payuSealer = makeSealer({
  label: 'payu-md5-key',
  legacy: ['PAYU_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania klucza PayU',
})

export function sealSecret(plain: string): string {
  return payuSealer.seal(plain)
}

export function unsealSecret(sealed: string): string {
  if (!sealed.startsWith('v1.')) throw new Error('Nieznany format zaszyfrowanego klucza PayU')
  return payuSealer.open(sealed)
}
