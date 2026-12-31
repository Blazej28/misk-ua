import { makeSealer } from '@/lib/security/data-key'

/** Klucze i hasła usług projektów informatycznych (AES-256-GCM): klucz API do pobierania kosztów i „Klucze i hasła”. */
export const projectServiceSealer = makeSealer({
  label: 'project-service-secret',
  legacy: ['SESSION_SECRET', 'SUPABASE_SERVICE_ROLE_KEY'],
  prefix: 'v1.',
  missing: 'Brak sekretu serwera do szyfrowania kluczy projektu',
})
