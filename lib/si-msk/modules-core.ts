import { canView, isOwnOnlyRole, type Permission } from '@/lib/team'

/**
 * Moduły aplikacji, które MiSKa może odczytać narzędziem dane_modulu (WhatsApp i czat w aplikacji).
 * Każdy moduł jest dostępny tylko wtedy, gdy rola widzi go w aplikacji (te same zasady co menu i API).
 */
export const SI_MODULES = [
  'polisy',
  'pojazdy',
  'projekty',
  'naleznosci',
  'zobowiazania',
  'magazyn',
  'sprzedaz',
  'oferty',
  'zuzycie',
  'kaucje',
  'cykliczne',
  'bank',
  'licencje',
  'badania_sprzetu',
] as const
export type SiModule = (typeof SI_MODULES)[number]

export const SI_MODULE_LABELS: Record<SiModule, string> = {
  polisy: 'Polisy ubezpieczeniowe (zakres, ubezpieczyciel, okres, składki, najbliższa płatność)',
  pojazdy: 'Pojazdy firmowe (rejestracja, marka, kierowca, przegląd, wymiana oleju, polisy auta)',
  projekty: 'Projekty / budowy (zleceniodawca, umowa, daty, sprzedaż i zakupy na projekt)',
  naleznosci: 'Należności: niezapłacone faktury sprzedaży (kto zalega, ile, termin)',
  zobowiazania: 'Zobowiązania: niezapłacone faktury zakupowe (komu, ile, termin)',
  magazyn:
    'Magazyn z faktur i magazyn budowy: liczba pozycji, stany, wartość, poniżej minimum, wydania na budowy, remanenty',
  sprzedaz:
    'Sprzedaż netto i brutto wg miesięcy i lat (faktury z aplikacji + KSeF), od początku danych, także dla jednego nabywcy',
  oferty:
    'Oferty dla klientów (numer, klient, kwota, status, ważność); z numerem oferty w „szukaj” także wszystkie pozycje: ilość, cena, kalkulacja z kosztów (mat. podstawowy, mat. pomocniczy, robocizna, %), zestaw materiałów, dopasowanie z zapytania',
  zuzycie:
    'Zużycie materiałów (zakładka przy cenniku): materiały z cenami (także z faktur zakupu) i zestawy dla rodzajów prac ze zużyciem na j.m.; z nich liczy się materiał pomocniczy pozycji cennika i ofert',
  kaucje: 'Kaucje gwarancyjne zatrzymane przez zamawiających (kwota, termin zwrotu)',
  cykliczne: 'Faktury cykliczne (harmonogramy, następne wystawienie)',
  bank: 'Bank: rachunki firmy, wpływy i wydatki z wyciągów, nierozliczone operacje',
  licencje:
    'Licencje firmy z Moje dokumenty → Licencje (licencja transportowa, na oprogramowanie, koncesje, zezwolenia, uprawnienia): numer, wydawca, ważna od–do, status (ważna, wygasa wkrótce, wygasła, bezterminowa)',
  badania_sprzetu:
    'Огляди та випробування обладнання з Фірма → Огляди обладнання (ОТК, огляд устаткування підвищеної небезпеки, тахограф, ізоляція, сервіс): обладнання, реєстраційний номер, дата огляду, наступний термін, стан (чинний, термін наближається, прострочено)',
}

/** Moduły aplikacji (włączane w ustawieniach firmy), od których zależy dany moduł MiSKi. */
export const SI_MODULE_APP_KEY: Partial<
  Record<SiModule, 'insurance' | 'vehicles' | 'projects' | 'warehouse' | 'offers' | 'retention' | 'recurring'>
> = {
  polisy: 'insurance',
  pojazdy: 'vehicles',
  projekty: 'projects',
  magazyn: 'warehouse',
  oferty: 'offers',
  zuzycie: 'offers',
  kaucje: 'retention',
  cykliczne: 'recurring',
}

export function siModulesFor(
  role: string | null,
  permissions: readonly Permission[],
  isSuperAdmin = false,
): SiModule[] {
  if (isSuperAdmin) return [...SI_MODULES]
  const out: SiModule[] = []
  if (canView(role, permissions, 'fleet')) out.push('polisy')
  if (canView(role, permissions, 'documents')) out.push('pojazdy')
  if (
    canView(role, permissions, 'invoices') ||
    canView(role, permissions, 'documents') ||
    canView(role, permissions, 'reports')
  )
    out.push('projekty')
  if (canView(role, permissions, 'invoices')) out.push('naleznosci')
  if (canView(role, permissions, 'documents')) out.push('zobowiazania')
  // Te same obszary co w aplikacji: magazyn, oferty, kaucje i cykliczne są w menu Sprzedaż
  if (canView(role, permissions, 'invoices'))
    out.push('magazyn', 'sprzedaz', 'oferty', 'zuzycie', 'kaucje', 'cykliczne')
  if (canView(role, permissions, 'bank')) out.push('bank')
  if (canView(role, permissions, 'documents') && !isOwnOnlyRole(role)) out.push('licencje')
  if (canView(role, permissions, 'fleet')) out.push('badania_sprzetu')
  return out
}
