/**
 * Jednorazowy identyfikator próby zapisu (kolumna request_key, migracja 498). Ekran nadaje go raz na formularz i wysyła
 * przy każdym ponowieniu, a baza przyjmuje go raz – drugie kliknięcie albo ponowienie po zerwanym połączeniu nie
 * zapisuje niczego drugi raz. Bez importów serwerowych.
 */
export const newRequestKey = (): string => crypto.randomUUID()

/** Klucz z żądania; zły albo pusty = null (zapis bez kontroli powtórzeń, jak dawniej). */
export const parseRequestKey = (v: unknown): string | null =>
  typeof v === 'string' && /^[0-9A-Za-z-]{8,64}$/.test(v) ? v : null

/** Błąd bazy „ten klucz już jest” – próba zapisana wcześniej. */
export const isRequestRepeat = (e: { code?: string; message?: string } | null | undefined): boolean =>
  e?.code === '23505' && /request_key/.test(e.message ?? '')
