/**
 * Komu klient nadaje uprawnienia w KSeF.
 *
 * Dwa warianty (okres przejściowy):
 * - OSOBA (dotychczas): aplikacja loguje się osobistym certyfikatem KSeF (PESEL),
 *   więc uprawnienie jest nadane osobie wskazanej PESEL-em – KSEF_GRANT_TARGET.
 * - PODMIOT (docelowo V-Task): gdy ustawione są NEXT_PUBLIC_KSEF_ENTITY_NIP i
 *   NEXT_PUBLIC_KSEF_ENTITY_NAME (oraz na serwerze KSEF_ENTITY_CERT_PEM/KEY – certyfikat KSeF
 *   z NIP-em tego podmiotu), nowe uprawnienia nadajemy podmiotowi na NIP, a logowanie
 *   próbuje najpierw certyfikatu podmiotu, potem osobistego (lib/ksef/ksef-client.ts).
 */
export const KSEF_GRANT_TARGET = {
  name: 'Błażej Dąbrowski',
  firstName: 'Błażej',
  lastName: 'Dąbrowski',
  office: 'Twoja Super Księgowa',
} as const
// PESEL osoby NIE jest w tym pliku (ten plik trafia do przeglądarki): serwer bierze go z
// lib/ksef/grant-target-server.ts, a ekrany pobierają go po zalogowaniu z GET /api/ksef/grant-target.

const ENTITY_NIP = String(process.env.NEXT_PUBLIC_KSEF_ENTITY_NIP ?? '').replace(/\D/g, '')
const ENTITY_NAME = String(process.env.NEXT_PUBLIC_KSEF_ENTITY_NAME ?? '').trim()

/** Podmiot (NIP), któremu nadajemy uprawnienia – puste, dopóki nie jest skonfigurowany */
export const KSEF_ENTITY_TARGET = { nip: ENTITY_NIP, name: ENTITY_NAME } as const
export const KSEF_ENTITY_ACTIVE = /^\d{10}$/.test(ENTITY_NIP) && ENTITY_NAME.length >= 5

/** „osobie: Błażej Dąbrowski, PESEL …” albo „podmiotowi: V-Task, NIP …” (bez PESEL-u, gdy jeszcze nieznany) */
export function grantWho(pesel?: string | null): string {
  return KSEF_ENTITY_ACTIVE
    ? `podmiotowi: ${ENTITY_NAME}, NIP ${ENTITY_NIP}`
    : `osobie: ${KSEF_GRANT_TARGET.name}${pesel ? `, PESEL ${pesel}` : ''}`
}

/** Ręczne nadanie w portalu KSeF: co wybrać */
export function grantKind(pesel?: string | null): string {
  return KSEF_ENTITY_ACTIVE
    ? `„Podmiotowi” (uprawnienia do obsługi faktur), identyfikator NIP ${ENTITY_NIP} (${ENTITY_NAME})`
    : `„Osobie fizycznej do pracy w KSeF”, identyfikator PESEL${pesel ? ` ${pesel}` : ''} (${KSEF_GRANT_TARGET.name})`
}

export const KSEF_PORTAL_URL = 'https://ap.ksef.mf.gov.pl/web/'

export function noPermissionShort(pesel?: string | null): string {
  return `Brak uprawnień — firma musi w portalu KSeF (${KSEF_PORTAL_URL}) w „Uprawnienia → Nadaj uprawnienie” wybrać ${grantKind(pesel)}, zakres: wystawiania i przeglądania faktur`
}
