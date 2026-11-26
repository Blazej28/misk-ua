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
  re: RegExp
}

export const EXISTING_FEATURES: Feature[] = [
  { id: 'invoices', label: 'Faktury sprzedaży, korekty i wysyłka do KSeF', re: /faktur|ksef|korekt|paragon.*faktur|sprzeda/ },
  { id: 'purchases', label: 'Faktury zakupu i koszty z KSeF', re: /zakup|koszt|wydatk|dostawc|hurtowni/ },
  { id: 'bank', label: 'Wyciągi bankowe i dopasowanie płatności', re: /bank|wyciąg|wyciag|płatnoś|platnos|przelew|należnoś|naleznos|windyk|przeterm/ },
  { id: 'taxes', label: 'Podatki, ZUS, VAT i JPK', re: /podat|zus|vat|jpk|\bpit|\bcit\b|deklarac|urząd|urzad/ },
  { id: 'documents', label: 'Dokumenty i zdjęcia paragonów', re: /dokument|skan|zdjęci|zdjec|paragon|archiw/ },
  { id: 'cash', label: 'Sprzedaż z kasy fiskalnej (raporty dobowe i miesięczne)', re: /kas[ay]\b|kasa fisk|fiskaln|utarg|raport dobow/ },
  { id: 'products', label: 'Cennik usług i towarów', re: /cennik|usług|uslug|towar|produkt/ },
  { id: 'recurring', label: 'Faktury cykliczne (abonamenty)', module: 'recurring', re: /cykliczn|abonament|co miesiąc|co miesiac|stał[aey] klient|subskryp|karnet/ },
  { id: 'projects', label: 'Projekty, budżety i zakresy prac', module: 'projects', re: /projekt|budżet|budzet|inwestyc|budow|zlecen[iy]a? (budow|remont)|kosztorys|zakres prac/ },
  { id: 'warehouse', label: 'Magazyn i stany towarów', module: 'warehouse', re: /magazyn|stan[ y]|zapas|towar|inwentar|materia/ },
  { id: 'offers', label: 'Oferty dla klientów i protokoły odbioru', module: 'offers', re: /ofert|wycen|kosztorys|protok|odbior|odbiór|\bvin\b|rejestrac/ },
  { id: 'hr', label: 'Pracownicy, umowy, czas pracy i listy płac', module: 'hr', re: /pracown|kadr|płac|plac[ae]|wynagrodz|umow|zlecen|urlop|nieobecn|ekip|godzin|czas pracy|lista obecn/ },
  { id: 'reports', label: 'Zestawienia: wydatki, opłacalność, koszty ogólne', module: 'reports', re: /zestawien|raport|analiz|opłacaln|oplacaln|rentown|zysk|marż|marz|statysty/ },
  { id: 'insurance', label: 'Polisy z przypomnieniami o płatnościach', module: 'insurance', re: /polis|ubezpiecz|\boc\b|\bac\b|ocp/ },
  { id: 'vehicles', label: 'Pojazdy: przeglądy, polisy i koszty aut', module: 'vehicles', re: /\baut[oay]?\b|samoch|pojazd|flot|przegląd|przeglad|leasing|ciężar|ciezar|\bbus/ },
  { id: 'miska', label: 'MiSKA: asystentka odpowiadająca na pytania o firmę', module: 'si_msk', re: /asystent|pytan|\bai\b|sztuczn|czat|chat|miska/ },
]

export interface MissingFeature {
  id: string
  label: string
  re: RegExp
}

/** Rzeczy, o które klienci pytają, a których program jeszcze nie ma: pokazujemy je jako „stworzymy dla Ciebie”. */
export const MISSING_FEATURES: MissingFeature[] = [
  { id: 'calendar', label: 'Kalendarz wizyt i rezerwacje online', re: /kalendar|rezerwac|wizy[tc]|terminarz|umawian/ },
  { id: 'reminders', label: 'SMS i e-mail z przypomnieniem o wizycie', re: /przypomn\w* (o )?wizy[tc]|sms.*wizy[tc]|wizy[tc].*sms/ },
  { id: 'shifts', label: 'Grafik pracy i zmian pracowników', re: /grafik|zmian[ay]? prac|harmonogram prac|dyżur|dyzur/ },
  { id: 'commission', label: 'Prowizje pracowników od sprzedaży', re: /prowizj/ },
  { id: 'loyalty', label: 'Program lojalnościowy i punkty dla klientów', re: /lojaln|punkt[yó]w? dla klient|karta stał/ },
  { id: 'vouchers', label: 'Ewidencja bonów podarunkowych i ich wykorzystania', re: /bon[yó]?w?\b|voucher|karta podarunk/ },
  { id: 'shop', label: 'Sklep internetowy i zamówienia online', re: /sklep (internet|online)|e-?commerce|woocommerce|shoper|zamówienia online|zamowienia online/ },
  { id: 'marketplace', label: 'Integracja z Allegro i marketplace’ami', re: /allegro|amazon|marketplace|olx/ },
  { id: 'crm', label: 'CRM: lejek sprzedaży i historia kontaktu z klientem', re: /crm|lejek|lead|historia kontakt/ },
  { id: 'transport', label: 'Zlecenia transportowe, CMR i rozliczenie tras', re: /cmr|zlecen\w* transport|tras[ay]?\b|kilometrówk|kilometrowk|spedyc/ },
  { id: 'tacho', label: 'Odczyt tachografu i czasu jazdy kierowców', re: /tachograf|czas jazdy/ },
  { id: 'fx', label: 'Faktury w EUR z kursem NBP i rozrachunki walutowe', re: /\beur\b|euro|walut|kurs nbp/ },
  { id: 'gps', label: 'Lokalizacja aut i ekip na mapie', re: /gps|lokalizac|na mapie|śledzen|sledzen/ },
  { id: 'portal', label: 'Panel dla klienta końcowego (status zlecenia, dokumenty)', re: /panel (dla )?klient|portal klient|status zlecen/ },
  { id: 'esign', label: 'Podpis umów i protokołów na telefonie', re: /podpis/ },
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
