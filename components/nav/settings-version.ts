/**
 * Etap 4 nawigacji (17.12.2026): Ustawienia w jednym miejscu. Ekran /settings w sekcjach (Moje konto, Firma,
 * Połączenia, Program, Historia i archiwum) z pozycjami dawnego „Zarządzania”; „Zarządzanie” w skrótach i na telefonie
 * nazywa się „Ustawienia”. false = stary układ (karty bez sekcji, stare nazwy).
 */
export const SETTINGS_V2 = true

export type SettingsSection = 'konto' | 'firma' | 'polaczenia' | 'program' | 'historia'

export const SETTINGS_SECTIONS: { id: SettingsSection; title: string }[] = [
  { id: 'konto', title: 'Moje konto' },
  { id: 'firma', title: 'Firma' },
  { id: 'polaczenia', title: 'Połączenia' },
  { id: 'program', title: 'Program' },
  { id: 'historia', title: 'Historia i archiwum' },
]

/** Pozycje „Zarządzania” pokazywane jako karty Ustawień (widoczność liczy menu – te same warunki co dotąd). */
export const MANAGEMENT_CARDS: Record<string, { section: SettingsSection; title: string; description: string }> = {
  '/settings/whatsapp': {
    section: 'polaczenia',
    title: 'Integracja WhatsApp',
    description: 'Konfiguracja i test połączenia',
  },
  '/settings/phones': {
    section: 'polaczenia',
    title: 'Numery telefonów WhatsApp',
    description: 'Numery kontaktowe firmy',
  },
  '/activity': {
    section: 'historia',
    title: 'Historia faktur',
    description: 'Kto i kiedy zmienił status faktury',
  },
  '/archive': {
    section: 'historia',
    title: 'Archiwum',
    description: 'Zamknięte miesiące i ich wyniki',
  },
}
