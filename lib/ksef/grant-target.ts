/**
 * Stary sposób połączenia (do 3.12.2026): firmy nadawały w KSeF uprawnienie osobie KSEF_GRANT_TARGET (PESEL)
 * albo podmiotowi KSEF_ENTITY_TARGET, a aplikacja logowała się certyfikatem platformy.
 * Dziś każda firma ma własny token KSeF (lib/ksef/client-connect.ts, lib/ksef/credentials.ts), a certyfikat
 * platformy jest wyłączony (lib/ksef/ksef-client.ts → platformCertEnabled). Dane poniżej służą tylko do
 * rozpoznania i usunięcia starych uprawnień oraz do opisów na ekranach. PESEL-u nie ma w kodzie.
 */
export const KSEF_GRANT_TARGET = {
  name: 'Błażej Dąbrowski',
  firstName: 'Błażej',
  lastName: 'Dąbrowski',
  office: 'Twoja Super Księgowa',
} as const

const ENTITY_NIP = String(process.env.NEXT_PUBLIC_KSEF_ENTITY_NIP ?? '').replace(/\D/g, '')
const ENTITY_NAME = String(process.env.NEXT_PUBLIC_KSEF_ENTITY_NAME ?? '').trim()

/** Podmiot (NIP) ze starego sposobu połączenia – puste, gdy nieskonfigurowany */
export const KSEF_ENTITY_TARGET = { nip: ENTITY_NIP, name: ENTITY_NAME } as const

export const KSEF_PORTAL_URL = 'https://ap.ksef.mf.gov.pl/web/'
