import { makeSealer } from '@/lib/security/data-key'

/**
 * Szyfrowanie tokenów dostępowych firm (Meta, Twilio, SMSAPI) – AES-256-GCM.
 * Klucz: MISK_DATA_KEY (zalecany), inaczej CLIENT_COMM_ENCRYPTION_KEY / SESSION_SECRET / SUPABASE_SERVICE_ROLE_KEY –
 * z osobną domeną klucza; odczyt próbuje wszystkich (lib/security/data-key.ts). Tokeny nigdy nie wracają do przeglądarki.
 */
export const clientCommSealer = makeSealer({
  label: 'client-comm-token',
  legacy: ['CLIENT_COMM_ENCRYPTION_KEY', 'SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania tokenów komunikacji',
})

export function sealToken(plain: string): string {
  return clientCommSealer.seal(plain)
}

export function unsealToken(sealed: string | null | undefined): string | null {
  if (!sealed || !sealed.startsWith('v1.')) return null
  try {
    return clientCommSealer.open(sealed)
  } catch {
    return null
  }
}
