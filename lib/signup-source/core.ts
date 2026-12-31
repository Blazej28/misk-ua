/**
 * „Skąd się o nas dowiedziałeś?” – pytanie przy rejestracji (/register).
 * Odpowiedź trafia do tabeli signup_sources i do superadmina (e-mail + push, panel /nimda/skad-klienci).
 * Plik bez zależności serwerowych: używa go formularz i API.
 */

export const SIGNUP_SOURCES = [
  { value: 'znajomy', label: 'Z polecenia znajomego' },
  { value: 'ksiegowa', label: 'Od mojej księgowej / biura rachunkowego' },
  { value: 'google', label: 'Google / wyszukiwarka' },
  { value: 'facebook', label: 'Facebook / Instagram' },
  { value: 'linkedin', label: 'LinkedIn' },
  { value: 'youtube', label: 'YouTube / TikTok' },
  { value: 'reklama', label: 'Reklama' },
  { value: 'wydarzenie', label: 'Szkolenie, konferencja, wydarzenie' },
  { value: 'whatsapp', label: 'MiSKa na WhatsAppie' },
  { value: 'inne', label: 'Inne' },
] as const

export type SignupSource = (typeof SIGNUP_SOURCES)[number]['value']

export const SIGNUP_SOURCE_LABEL: Record<string, string> = Object.fromEntries(
  SIGNUP_SOURCES.map(s => [s.value, s.label]),
)

/** Źródła, przy których pytamy o osobę („Kto Cię polecił?”), a nie tylko o kilka słów. */
export const SIGNUP_SOURCE_ASKS_PERSON = new Set<string>(['znajomy', 'ksiegowa'])

export const SIGNUP_DETAILS_MAX = 300

export const SIGNUP_SOURCE_TEXTS = {
  label: 'Skąd się o nas dowiedziałeś? (opcjonalnie)',
  choose: 'Wybierz…',
  detailsPerson: 'Kto Cię polecił? (imię i nazwisko, firma albo e-mail)',
  detailsPersonPlaceholder: 'np. Anna Kowalska, Biuro Rachunkowe Kowalska',
  detailsOther: 'Napisz kilka słów (opcjonalnie)',
  detailsOtherPlaceholder: 'np. artykuł w internecie, ulotka, grupa na Facebooku',
}

export interface SignupSourceInput {
  source: SignupSource | null
  details: string | null
}

/** Czyści odpowiedź z formularza. null = osoba nic nie wybrała i nic nie wpisała. */
export function parseSignupSource(rawSource: unknown, rawDetails: unknown): SignupSourceInput | null {
  const src = typeof rawSource === 'string' && SIGNUP_SOURCE_LABEL[rawSource] ? (rawSource as SignupSource) : null
  const details =
    typeof rawDetails === 'string'
      ? rawDetails
          .replace(/[\u0000-\u001f\u007f]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, SIGNUP_DETAILS_MAX) || null
      : null
  if (!src && !details) return null
  return { source: src ?? (details ? 'inne' : null), details }
}

/** Tekst „skąd” do e-maila i listy: „Z polecenia znajomego: Anna Kowalska”. */
export function signupSourceText(source: string | null, details: string | null): string {
  const label = source ? (SIGNUP_SOURCE_LABEL[source] ?? source) : 'Nie podano'
  return details ? `${label}: ${details}` : label
}

/** E-mail wpisany w polu „Kto Cię polecił?” (do sprawdzenia, czy ta osoba ma konto w MiSK). */
export function emailInDetails(details: string | null): string | null {
  const m = details?.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)
  return m ? m[0].toLowerCase() : null
}
