/**
 * Komu klient nadaje uprawnienia w KSeF.
 *
 * Aplikacja loguje się do KSeF osobistym certyfikatem KSeF (identyfikator: PESEL),
 * dlatego uprawnienie musi być nadane OSOBIE wskazanej PESEL-em. Uprawnienie
 * nadane na NIP biura działa tylko z certyfikatem/pieczęcią zawierającą ten NIP.
 * Po zmianie certyfikatu zaktualizuj te dane.
 */
export const KSEF_GRANT_TARGET = {
  name: 'Błażej Dąbrowski',
  pesel: '84020315575',
  office: 'Twoja Super Księgowa',
} as const

export const KSEF_PORTAL_URL = 'https://ap.ksef.mf.gov.pl/web/'

export const KSEF_NO_PERMISSION_SHORT =
  `Brak uprawnień — firma musi w portalu KSeF (${KSEF_PORTAL_URL}) nadać uprawnienia osobie: ${KSEF_GRANT_TARGET.name}, PESEL ${KSEF_GRANT_TARGET.pesel} (przeglądanie i wystawianie faktur)`
