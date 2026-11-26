import type { ModuleKey } from '@/lib/modules'

/**
 * „Spersonalizuj demo”: z opisu potrzeb wybieramy funkcje, które program już ma
 * (moduł włącza się w demo), a te, których nie ma, pokazujemy jako „stworzymy dla Ciebie”.
 * Plik bez zależności serwerowych (UI i API).
 */

export interface Feature {
  id: string
  label: string
  /** Moduł programu, który trzeba włączyć (brak = funkcja zawsze dostępna) */
  module?: ModuleKey
  /** Strona programu z tą funkcją */
  href?: string
  re: RegExp
}

export const EXISTING_FEATURES: Feature[] = [
  { id: 'invoices', href: '/invoices', label: 'Faktury sprzedaży, korekty i wysyłka do KSeF', re: /faktur|ksef|korekt|paragon.*faktur|sprzeda/ },
  { id: 'purchases', label: 'Faktury zakupu i koszty z KSeF', re: /zakup|koszt|wydatk|dostawc|hurtowni/ },
  { id: 'bank', href: '/invoices/bank', label: 'Wyciągi bankowe i dopasowanie płatności', re: /bank|wyciąg|wyciag|płatnoś|platnos|przelew|należnoś|naleznos|windyk|przeterm/ },
  { id: 'taxes', href: '/client/taxes', label: 'Podatki, ZUS, VAT i JPK', re: /podat|zus|vat|jpk|\bpit|\bcit\b|deklarac|urząd|urzad/ },
  { id: 'documents', href: '/client/documents', label: 'Dokumenty i zdjęcia paragonów', re: /dokument|skan|zdjęci|zdjec|paragon|archiw/ },
  { id: 'cash', label: 'Sprzedaż z kasy fiskalnej (raporty dobowe i miesięczne)', re: /kas[ay]\b|kasa fisk|fiskaln|utarg|raport dobow/ },
  { id: 'products', href: '/invoices/price-list', label: 'Cennik usług i towarów', re: /cennik|usług|uslug|towar|produkt/ },
  { id: 'recurring', href: '/invoices/recurring', label: 'Faktury cykliczne (abonamenty)', module: 'recurring', re: /cykliczn|abonament|co miesiąc|co miesiac|stał[aey] klient|subskryp|karnet/ },
  { id: 'projects', href: '/invoices/projects', label: 'Projekty, budżety i zakresy prac', module: 'projects', re: /projekt|budżet|budzet|inwestyc|budow|zlecen[iy]a? (budow|remont)|kosztorys|zakres prac/ },
  { id: 'warehouse', href: '/invoices/warehouse', label: 'Magazyn i stany towarów', module: 'warehouse', re: /magazyn|stan[ y]|zapas|towar|inwentar|materia/ },
  { id: 'offers', href: '/invoices/offers', label: 'Oferty dla klientów i protokoły odbioru', module: 'offers', re: /ofert|wycen|kosztorys|protok|odbior|odbiór|\bvin\b|rejestrac/ },
  { id: 'hr', href: '/hr', label: 'Pracownicy, umowy, czas pracy i listy płac', module: 'hr', re: /pracown|zatrudni|kadr|płac|plac[ae]|wynagrodz|umow|zlecen|urlop|nieobecn|ekip|godzin|czas pracy|lista obecn/ },
  { id: 'reports', href: '/client/reports', label: 'Zestawienia: wydatki, opłacalność, koszty ogólne', module: 'reports', re: /zestawien|raport|analiz|opłacaln|oplacaln|rentown|zysk|marż|marz|statysty/ },
  { id: 'insurance', href: '/client/insurance', label: 'Polisy z przypomnieniami o płatnościach', module: 'insurance', re: /polis|ubezpiecz|\boc\b|\bac\b|ocp/ },
  { id: 'vehicles', href: '/client/vehicles', label: 'Pojazdy: przeglądy, polisy i koszty aut', module: 'vehicles', re: /\baut[oay]?\b|samoch|pojazd|flot|przegląd|przeglad|leasing|ciężar|ciezar|\bbus/ },
  { id: 'miska', href: '/si-msk', label: 'MiSKA: asystentka odpowiadająca na pytania o firmę', module: 'si_msk', re: /asystent|pytan|\bai\b|sztuczn|czat|chat|miska/ },
]

export interface MissingFeature {
  id: string
  label: string
  /** Krótka nazwa do menu */
  short: string
  /** Co ta funkcja będzie robić (strona „Napiszemy dla Ciebie”) */
  desc: string
  re: RegExp
}

/** Rzeczy, o które klienci pytają, a których program jeszcze nie ma: pokazujemy je jako „stworzymy dla Ciebie”. */
export const MISSING_FEATURES: MissingFeature[] = [
  { id: 'calendar', short: 'Kalendarz wizyt', desc: 'Kalendarz wizyt z rezerwacją online: klient sam wybiera termin, a Ty widzisz grafik dnia i od razu wystawiasz paragon lub fakturę po wizycie.', label: 'Kalendarz wizyt i rezerwacje online', re: /kalendar|rezerwac|wizy[tc]|terminarz|umawian/ },
  { id: 'reminders', short: 'SMS o wizycie', desc: 'Automatyczny SMS albo e-mail dzień przed wizytą, z możliwością potwierdzenia lub odwołania terminu.', label: 'SMS i e-mail z przypomnieniem o wizycie', re: /przypomn\w* (o )?wizy[tc]|sms.*wizy[tc]|wizy[tc].*sms/ },
  { id: 'shifts', short: 'Grafik pracy', desc: 'Grafik pracy na tydzień i miesiąc: zmiany, dyżury i urlopy w jednym widoku, z podglądem godzin do listy płac.', label: 'Grafik pracy i zmian pracowników', re: /grafik|zmian[ay]? prac|harmonogram prac|dyżur|dyzur/ },
  { id: 'commission', short: 'Prowizje', desc: 'Prowizje od sprzedaży i usług liczone dla każdego pracownika, gotowe do doliczenia do wypłaty.', label: 'Prowizje pracowników od sprzedaży', re: /prowizj/ },
  { id: 'loyalty', short: 'Program lojalnościowy', desc: 'Punkty i rabaty dla stałych klientów, naliczane przy każdym zakupie.', label: 'Program lojalnościowy i punkty dla klientów', re: /lojaln|punkt[yó]w? dla klient|karta stał/ },
  { id: 'vouchers', short: 'Bony podarunkowe', desc: 'Ewidencja bonów podarunkowych: sprzedaż, numer, termin ważności i wykorzystanie, z poprawnym rozliczeniem VAT.', label: 'Ewidencja bonów podarunkowych i ich wykorzystania', re: /bon[yó]?w?\b|voucher|karta podarunk/ },
  { id: 'shop', short: 'Sklep internetowy', desc: 'Sklep internetowy połączony z programem: zamówienia, płatności i faktury bez przepisywania.', label: 'Sklep internetowy i zamówienia online', re: /sklep\w* (internet|online)|e-?commerce|woocommerce|shoper|zamówienia online|zamowienia online/ },
  { id: 'marketplace', short: 'Allegro i marketplace', desc: 'Zamówienia z Allegro i innych platform trafiają do programu, a faktury i stany magazynu aktualizują się same.', label: 'Integracja z Allegro i marketplace’ami', re: /allegro|amazon|marketplace|olx/ },
  { id: 'crm', short: 'CRM i lejek sprzedaży', desc: 'Historia kontaktu z każdym klientem, lejek sprzedaży i przypomnienia o kolejnym telefonie.', label: 'CRM: lejek sprzedaży i historia kontaktu z klientem', re: /crm|lejek|lead|historia kontakt/ },
  { id: 'transport', short: 'Zlecenia transportowe i CMR', desc: 'Zlecenia transportowe, dokumenty CMR i rozliczenie tras z kilometrami i kosztami.', label: 'Zlecenia transportowe, CMR i rozliczenie tras', re: /cmr|zlecen\w* transport|tras[ay]?\b|kilometrówk|kilometrowk|spedyc/ },
  { id: 'tacho', short: 'Tachograf', desc: 'Odczyt danych z tachografu i pilnowanie czasu jazdy kierowców.', label: 'Odczyt tachografu i czasu jazdy kierowców', re: /tachograf|czas jazdy/ },
  { id: 'fx', short: 'Faktury w walutach', desc: 'Faktury w euro i innych walutach z kursem NBP z dnia poprzedniego i rozrachunki różnic kursowych.', label: 'Faktury w EUR z kursem NBP i rozrachunki walutowe', re: /\beur\b|euro|walut|kurs nbp/ },
  { id: 'gps', short: 'Mapa aut i ekip', desc: 'Mapa z lokalizacją aut i ekip, z historią przejazdów.', label: 'Lokalizacja aut i ekip na mapie', re: /gps|lokalizac|na mapie|śledzen|sledzen/ },
  { id: 'portal', short: 'Panel dla klienta', desc: 'Panel dla Twojego klienta: status zlecenia, dokumenty i faktury w jednym miejscu.', label: 'Panel dla klienta końcowego (status zlecenia, dokumenty)', re: /panel (dla )?klient|portal klient|status zlecen/ },
  { id: 'workshops', short: 'Zapisy na warsztaty', desc: 'Zapisy na warsztaty, degustacje i wydarzenia: lista miejsc, przedpłaty i przypomnienia dla uczestników.', label: 'Zapisy na warsztaty i wydarzenia', re: /warsztat|degustac|wydarze|zapis\w* na|kurs[yó]w?\b|szkoleni/ },
  { id: 'expiry', short: 'Daty ważności', desc: 'Partie towaru z datą ważności i ostrzeżenie, zanim coś się przeterminuje.', label: 'Daty ważności i partie towaru', re: /ważnoś|waznos|przydatnoś|przydatnos|parti[aei] towar/ },
  { id: 'esign', short: 'Podpis na telefonie', desc: 'Podpis umów i protokołów palcem na telefonie lub tablecie, z PDF-em od razu w dokumentach.', label: 'Podpis umów i protokołów na telefonie', re: /podpis/ },
]

export interface NeedsAnalysis {
  existing: Feature[]
  missing: MissingFeature[]
}

export function analyzeNeeds(text: string): NeedsAnalysis {
  const t = ` ${text.toLowerCase()} `
  return {
    existing: EXISTING_FEATURES.filter(f => f.re.test(t)),
    missing: MISSING_FEATURES.filter(f => f.re.test(t)),
  }
}

/** Moduły do włączenia dla wybranych funkcji (bez WhatsAppa: w demo i tak nic nie wysyła). */
export function modulesFor(featureIds: string[]): ModuleKey[] {
  const out = new Set<ModuleKey>()
  for (const f of EXISTING_FEATURES) if (featureIds.includes(f.id) && f.module) out.add(f.module)
  return [...out]
}

export const missingFeature = (id: string) => MISSING_FEATURES.find(f => f.id === id) ?? null
export const existingFeature = (id: string) => EXISTING_FEATURES.find(f => f.id === id) ?? null
export const isMissingId = (id: unknown): id is string => typeof id === 'string' && MISSING_FEATURES.some(f => f.id === id)
