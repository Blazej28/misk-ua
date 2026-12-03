/**
 * Polityka prywatności (RODO), regulamin i umowa powierzenia mają wspólną wersję. Zmiana treści = nowa wersja,
 * wtedy każdy użytkownik po zalogowaniu akceptuje ją ponownie.
 */
export const PRIVACY_POLICY_VERSION = '2026-12-03'

/** Dane administratora z ustawień Vercel (bez nich strona pokazuje ogólny opis operatora). */
export function privacyController() {
  return {
    name: process.env.PRIVACY_CONTROLLER_NAME?.trim() || 'operator serwisu Moja Super Księgowa (MiSKA)',
    address: process.env.PRIVACY_CONTROLLER_ADDRESS?.trim() || null,
    email: process.env.PRIVACY_CONTACT_EMAIL?.trim() || null,
  }
}

/** Podmioty, którym powierzamy dane (podprzetwarzający). */
export const PRIVACY_PROCESSORS: { name: string; purpose: string }[] = [
  { name: 'Supabase', purpose: 'baza danych aplikacji (szyfrowana, dostęp tylko z serwera aplikacji)' },
  { name: 'Vercel', purpose: 'serwery aplikacji, przechowywanie plików (prywatny magazyn) i bramka AI Gateway' },
  { name: 'Anthropic (modele Claude)', purpose: 'odczyt dokumentów i asystent MiSKA, przez bramkę Vercel AI Gateway' },
  { name: 'OpenAI', purpose: 'zapasowy odczyt dokumentów w Centrum AI, przez bramkę Vercel AI Gateway' },
  { name: 'Meta / WhatsApp', purpose: 'wiadomości WhatsApp, gdy firma włączy tę funkcję' },
  { name: 'Resend', purpose: 'wysyłka e-maili z aplikacji (np. faktur do kontrahentów)' },
  { name: 'Ministerstwo Finansów (KSeF), GUS, CEIDG', purpose: 'wysyłka faktur do KSeF i sprawdzanie danych firm po NIP' },
]
