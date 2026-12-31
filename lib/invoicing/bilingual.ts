import { INVOICE_LABELS_UK } from '@/lib/country/ua/invoice-labels'
import { APP_LOCALE } from '@/lib/country'

/**
 * Język wydruku faktury: po polsku, tylko po angielsku / niemiecku, albo dwujęzyczna
 * (polski + drugi język: niemiecki, angielski albo czeski).
 *
 * Treść faktury (nazwy, adresy, pozycje) zostaje taka, jak wpisano. Tłumaczymy tylko
 * stałe etykiety pól, np. „Sprzedawca / Verkäufer”, „Sprzedawca / Seller”, „Sprzedawca / Prodávający”.
 * W dwujęzycznej polski tekst jest pierwszy. Faktura w KSeF (XML FA(3)) jest zawsze ustrukturyzowana
 * po polsku – język dotyczy tylko wydruku / PDF dla nabywcy i nie zależy od języka interfejsu.
 * Kod 'pl' w zapisie oznacza język kraju wersji (PL: polski, SK: słowacki, UA: ukraiński).
 */

/** Język kraju wersji na wydruku (PL: etykiety są już po polsku). */
const HOME_LOCALE = 'uk-UA'
export function homeLabel(pl: string): string {
  return INVOICE_LABELS_UK[pl] ?? pl
}

export const INVOICE_LANGUAGES = [
  // UA: kod 'pl' = język kraju (ukraiński); napisy od razu po ukraińsku
  { code: 'pl', label: 'Лише українською' },
  { code: 'en', label: 'Лише англійською' },
  { code: 'de', label: 'Лише німецькою' },
  { code: 'pl-en', label: 'Двомовний: українська і англійська' },
  { code: 'pl-de', label: 'Двомовний: українська і німецька' },
  { code: 'pl-cs', label: 'Двомовний: українська і чеська' },
] as const

export type InvoiceLanguage = (typeof INVOICE_LANGUAGES)[number]['code']
export type SecondLanguage = 'de' | 'en' | 'cs'

const CODES: readonly string[] = INVOICE_LANGUAGES.map(l => l.code)

export function cleanInvoiceLanguage(v: unknown): InvoiceLanguage {
  return typeof v === 'string' && CODES.includes(v) ? (v as InvoiceLanguage) : 'pl'
}

/** Drugi język faktury dwujęzycznej (null = faktura w jednym języku). */
export function secondLanguage(v: unknown): SecondLanguage | null {
  const c = cleanInvoiceLanguage(v)
  return c.startsWith('pl-') ? (c.slice(3) as SecondLanguage) : null
}

/** Język wydruku: główny ('home' = język kraju wersji albo obcy) i opcjonalny drugi. */
export type PrintLang = 'home' | SecondLanguage
export interface DocLang {
  primary: PrintLang
  second: SecondLanguage | null
}

export function docLang(v: unknown): DocLang {
  const c = cleanInvoiceLanguage(v)
  if (c === 'en' || c === 'de') return { primary: c, second: null }
  return { primary: 'home', second: secondLanguage(c) }
}

/** Kod BCP-47 języka głównego wydruku (atrybut lang, formaty liczb). */
export function docLocale(d: DocLang): string {
  return d.primary === 'en' ? 'en-GB' : d.primary === 'de' ? 'de-DE' : HOME_LOCALE
}

/** Etykiety faktury: polski → niemiecki. */
export const INVOICE_LABELS_DE: Record<string, string> = {
  // nowy wygląd faktury
  'Nazwa towaru lub usługi': 'Bezeichnung der Ware oder Leistung',
  'Cena netto': 'Nettopreis',
  'Cena brutto': 'Bruttopreis',
  'Wartość netto': 'Nettobetrag',
  'Kwota VAT': 'MwSt.-Betrag',
  'Wartość brutto': 'Bruttobetrag',
  'Razem brutto słownie': 'Bruttosumme in Worten',
  'Szczegóły płatności': 'Zahlungsdetails',
  'Forma płatności': 'Zahlungsart',
  'Status płatności': 'Zahlungsstatus',
  Opłacona: 'Bezahlt',
  Nieopłacona: 'Unbezahlt',
  'Częściowo opłacona': 'Teilweise bezahlt',
  Waluta: 'Währung',
  'Numer konta': 'Kontonummer',
  'Tytuł przelewu': 'Verwendungszweck',
  Uwagi: 'Anmerkungen',
  'Weryfikacja w KSeF': 'Prüfung im KSeF',
  DUPLIKAT: 'DUPLIKAT',
  // rodzaje faktur
  'Faktura VAT': 'Rechnung',
  'Faktura korygująca': 'Korrekturrechnung',
  'Korekta faktury zaliczkowej': 'Korrektur der Anzahlungsrechnung',
  'Korekta faktury końcowej': 'Korrektur der Schlussrechnung',
  'Faktura zaliczkowa': 'Anzahlungsrechnung',
  'Faktura końcowa (rozliczeniowa)': 'Schlussrechnung',
  'Faktura uproszczona': 'Vereinfachte Rechnung',
  'Faktura proforma': 'Proformarechnung',
  // nagłówek
  'SZKIC – bez numeru': 'ENTWURF – ohne Nummer',
  'Numer KSeF': 'KSeF-Nummer',
  ANULOWANA: 'STORNIERT',
  'Data wystawienia': 'Ausstellungsdatum',
  'Miejsce wystawienia': 'Ausstellungsort',
  'Data sprzedaży': 'Leistungsdatum',
  'Data otrzymania zaliczki': 'Datum des Zahlungseingangs',
  // korekta
  'Korekta faktury': 'Korrektur der Rechnung',
  'z dnia': 'vom',
  Przyczyna: 'Grund',
  'Przed korektą': 'Vor der Korrektur',
  'Po korekcie': 'Nach der Korrektur',
  // strony
  Sprzedawca: 'Verkäufer',
  Nabywca: 'Käufer',
  NIP: 'Steuernummer',
  'VAT UE': 'USt-IdNr.',
  'Nr identyfikacyjny': 'Identifikationsnummer',
  'Nr BDO': 'BDO-Nr.',
  'Nr EORI': 'EORI-Nr.',
  'Podmiot trzeci': 'Dritte Partei',
  'Nr klienta': 'Kunden-Nr.',
  'Umowa nr': 'Vertrag Nr.',
  'Zamówienie nr': 'Bestellung Nr.',
  tel: 'Tel.',
  '(dane firmy pojawią się po wystawieniu)': '(Firmendaten erscheinen nach der Ausstellung)',
  // pozycje
  Zamówienie: 'Bestellung',
  'Pozycje zamówienia': 'Bestellpositionen',
  'Lp.': 'Pos.',
  Nazwa: 'Bezeichnung',
  Ilość: 'Menge',
  'J.m.': 'Einheit',
  Cena: 'Preis',
  Rabat: 'Rabatt',
  Netto: 'Netto',
  VAT: 'MwSt.',
  Brutto: 'Brutto',
  // podsumowanie
  Stawka: 'Steuersatz',
  'Różnica wg stawki': 'Differenz nach Steuersatz',
  'Zaliczka wg stawki': 'Anzahlung nach Steuersatz',
  'Pozostało wg stawki': 'Restbetrag nach Steuersatz',
  Razem: 'Summe',
  'Wartość zamówienia brutto': 'Bestellwert brutto',
  'Otrzymana zaliczka': 'Erhaltene Anzahlung',
  'Wartość zamówienia brutto po korekcie': 'Bestellwert brutto nach Korrektur',
  'Zaliczka przed korektą': 'Anzahlung vor Korrektur',
  'Zaliczka po korekcie': 'Anzahlung nach Korrektur',
  'Pozostało do zapłaty przed korektą': 'Restbetrag vor Korrektur',
  'Pozostało do zapłaty po korekcie': 'Restbetrag nach Korrektur',
  Zaliczka: 'Anzahlung',
  faktura: 'Rechnung',
  z: 'vom',
  Kurs: 'Wechselkurs',
  'VAT w PLN': 'MwSt. in PLN',
  // płatność
  'Sposób płatności': 'Zahlungsart',
  'Termin płatności': 'Zahlungsfrist',
  Konto: 'Bankkonto',
  'Mechanizm podzielonej płatności': 'Split-Payment-Verfahren',
  'Odwrotne obciążenie': 'Steuerschuldnerschaft des Leistungsempfängers (Reverse Charge)',
  np: 'n. st.',
  oo: 'RC',
  'Procedura OSS': 'One-Stop-Shop (OSS)',
  'Podstawa zwolnienia z VAT': 'Grundlage der MwSt.-Befreiung',
  'Do zapłaty': 'Zu zahlen',
  'Do zwrotu': 'Zu erstatten',
  Zapłacono: 'Bezahlt',
  Słownie: 'In Worten',
  // sposoby płatności
  Przelew: 'Überweisung',
  Gotówka: 'Bar',
  Karta: 'Karte',
  Kompensata: 'Verrechnung',
  Inna: 'Sonstige',
  // stawki VAT (opisy)
  '0% (kraj)': '0% (Inland)',
  '0% WDT': '0% innergemeinschaftliche Lieferung',
  '0% eksport': '0% Ausfuhr',
  'zw (zwolnione)': 'zw (steuerfrei)',
  'np (poza krajem)': 'np (nicht im Inland steuerbar)',
  'np (usługi art. 100 ust. 1 pkt 4)': 'np (Leistungen, Reverse Charge im EU-Ausland)',
  'marża (procedura marży)': 'Differenzbesteuerung',
  'oo (odwrotne obciążenie)': 'oo (Reverse Charge)',
  '22% (dawna)': '22%',
  '7% (dawna)': '7%',
  // stopka
  'Zapłać szybko': 'Schnell bezahlen',
  // sprzedaż zagraniczna: adnotacje i kurs
  'Wewnątrzwspólnotowa dostawa towarów – stawka 0% (art. 42 ustawy o VAT)':
    'Steuerfreie innergemeinschaftliche Lieferung – 0% (Art. 138 MwStSystRL, Art. 42 poln. UStG)',
  'Eksport towarów – stawka 0% (art. 41 ust. 4 ustawy o VAT)':
    'Steuerfreie Ausfuhrlieferung – 0% (Art. 146 MwStSystRL, Art. 41 Abs. 4 poln. UStG)',
  'Usługa opodatkowana w kraju nabywcy (art. 28b ustawy o VAT, art. 196 dyrektywy 2006/112/WE)':
    'Steuerschuldnerschaft des Leistungsempfängers – Leistung im Land des Empfängers steuerbar (Art. 44, 196 MwStSystRL)',
  'Usługa niepodlegająca opodatkowaniu na terytorium Polski (art. 28b ustawy o VAT)':
    'In Polen nicht steuerbare Leistung (Art. 28b poln. UStG)',
  'kurs wpisany ręcznie': 'manuell eingegebener Kurs',
  'kurs z faktury pierwotnej': 'Kurs der ursprünglichen Rechnung',
  'kurs średni NBP z dnia': 'NBP-Mittelkurs vom',
  tabela: 'Tabelle',
  'Zeskanuj kod w aplikacji swojego banku (płatność kodem QR) – dane przelewu wypełnią się same. Albo otwórz link:':
    'Scannen Sie den Code in Ihrer Banking-App – die Überweisungsdaten werden automatisch ausgefüllt. Oder öffnen Sie den Link:',
  'Zeskanuj kod telefonem albo otwórz link z danymi do przelewu:':
    'Scannen Sie den Code mit dem Telefon oder öffnen Sie den Link mit den Zahlungsdaten:',
  'Wystawiono w MiSK – Moja Interaktywna Super Księgowa': 'Ausgestellt mit MiSK – Moja Interaktywna Super Księgowa',
  'Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.':
    'Scannen Sie den Code, um die Rechnung im polnischen KSeF-System zu prüfen.',
  'kurs średni NBU z dnia': 'Offizieller NBU-Kurs vom',
  'Експорт товарів – ставка ПДВ 0% (пп. 195.1.1 ст. 195 ПКУ)':
    'Ausfuhrlieferung – 0 % USt (Art. 195.1.1 ukrain. Steuergesetzbuch)',
  'Послуга нерезиденту – не є обʼєктом оподаткування ПДВ в Україні (п. 186.3 ст. 186 ПКУ)':
    'Leistung an Nichtansässigen – in der Ukraine nicht steuerbar (Art. 186.3 ukrain. Steuergesetzbuch)',
  'Постачання товарів нерезиденту': 'Lieferung an Nichtansässigen',
  'Податок сплачує покупець': 'Steuerschuldnerschaft des Leistungsempfängers',
  'без ПДВ': 'ohne USt.',
  'звільнено від ПДВ': 'steuerfrei',
  'не обʼєкт ПДВ': 'nicht steuerbar',
}

/** Etykiety faktury: polski → angielski. */
export const INVOICE_LABELS_EN: Record<string, string> = {
  // nowy wygląd faktury
  'Nazwa towaru lub usługi': 'Description of goods or services',
  'Cena netto': 'Net unit price',
  'Cena brutto': 'Gross unit price',
  'Wartość netto': 'Net amount',
  'Kwota VAT': 'VAT amount',
  'Wartość brutto': 'Gross amount',
  'Razem brutto słownie': 'Total gross in words',
  'Szczegóły płatności': 'Payment details',
  'Forma płatności': 'Payment method',
  'Status płatności': 'Payment status',
  Opłacona: 'Paid',
  Nieopłacona: 'Unpaid',
  'Częściowo opłacona': 'Partially paid',
  Waluta: 'Currency',
  'Numer konta': 'Account number',
  'Tytuł przelewu': 'Transfer reference',
  Uwagi: 'Notes',
  'Weryfikacja w KSeF': 'KSeF verification',
  DUPLIKAT: 'DUPLICATE',
  // rodzaje faktur
  'Faktura VAT': 'VAT Invoice',
  'Faktura korygująca': 'Corrective Invoice',
  'Korekta faktury zaliczkowej': 'Advance invoice correction',
  'Korekta faktury końcowej': 'Final invoice correction',
  'Faktura zaliczkowa': 'Advance Invoice',
  'Faktura końcowa (rozliczeniowa)': 'Final Invoice',
  'Faktura uproszczona': 'Simplified Invoice',
  'Faktura proforma': 'Pro Forma Invoice',
  // nagłówek
  'SZKIC – bez numeru': 'DRAFT – no number',
  'Numer KSeF': 'KSeF number',
  ANULOWANA: 'CANCELLED',
  'Data wystawienia': 'Issue date',
  'Miejsce wystawienia': 'Place of issue',
  'Data sprzedaży': 'Date of supply',
  'Data otrzymania zaliczki': 'Date of advance payment',
  // korekta
  'Korekta faktury': 'Correction of invoice',
  'z dnia': 'dated',
  Przyczyna: 'Reason',
  'Przed korektą': 'Before correction',
  'Po korekcie': 'After correction',
  // strony
  Sprzedawca: 'Seller',
  Nabywca: 'Buyer',
  NIP: 'Tax ID',
  'VAT UE': 'EU VAT No.',
  'Nr identyfikacyjny': 'ID number',
  'Nr BDO': 'BDO No.',
  'Nr EORI': 'EORI No.',
  'Podmiot trzeci': 'Third party',
  'Nr klienta': 'Customer No.',
  'Umowa nr': 'Contract No.',
  'Zamówienie nr': 'Order No.',
  tel: 'Phone',
  '(dane firmy pojawią się po wystawieniu)': '(company details will appear after issuing)',
  // pozycje
  Zamówienie: 'Order',
  'Pozycje zamówienia': 'Order items',
  'Lp.': 'No.',
  Nazwa: 'Description',
  Ilość: 'Qty',
  'J.m.': 'Unit',
  Cena: 'Unit price',
  Rabat: 'Discount',
  Netto: 'Net',
  VAT: 'VAT',
  Brutto: 'Gross',
  // podsumowanie
  Stawka: 'VAT rate',
  'Różnica wg stawki': 'Difference by VAT rate',
  'Zaliczka wg stawki': 'Advance by VAT rate',
  'Pozostało wg stawki': 'Remaining by VAT rate',
  Razem: 'Total',
  'Wartość zamówienia brutto': 'Gross order value',
  'Otrzymana zaliczka': 'Advance received',
  'Wartość zamówienia brutto po korekcie': 'Gross order value after correction',
  'Zaliczka przed korektą': 'Advance before correction',
  'Zaliczka po korekcie': 'Advance after correction',
  'Pozostało do zapłaty przed korektą': 'Remaining to pay before correction',
  'Pozostało do zapłaty po korekcie': 'Remaining to pay after correction',
  Zaliczka: 'Advance payment',
  faktura: 'invoice',
  z: 'dated',
  Kurs: 'Exchange rate',
  'VAT w PLN': 'VAT in PLN',
  // płatność
  'Sposób płatności': 'Payment method',
  'Termin płatności': 'Payment due date',
  Konto: 'Bank account',
  'Mechanizm podzielonej płatności': 'Split payment mechanism',
  'Odwrotne obciążenie': 'Reverse charge',
  np: 'n/a',
  oo: 'RC',
  'Procedura OSS': 'One-Stop-Shop (OSS) scheme',
  'Podstawa zwolnienia z VAT': 'Legal basis for VAT exemption',
  'Do zapłaty': 'Amount due',
  'Do zwrotu': 'Amount to be refunded',
  Zapłacono: 'Paid',
  Słownie: 'In words',
  // sposoby płatności
  Przelew: 'Bank transfer',
  Gotówka: 'Cash',
  Karta: 'Card',
  Kompensata: 'Offset',
  Inna: 'Other',
  // stawki VAT (opisy)
  '0% (kraj)': '0% (domestic)',
  '0% WDT': '0% intra-Community supply',
  '0% eksport': '0% export',
  'zw (zwolnione)': 'zw (exempt)',
  'np (poza krajem)': 'np (outside the scope of Polish VAT)',
  'np (usługi art. 100 ust. 1 pkt 4)': 'np (services, reverse charge in another EU country)',
  'marża (procedura marży)': 'Margin scheme',
  'oo (odwrotne obciążenie)': 'oo (reverse charge)',
  '22% (dawna)': '22%',
  '7% (dawna)': '7%',
  // stopka
  'Zapłać szybko': 'Pay now',
  // sprzedaż zagraniczna: adnotacje i kurs
  'Wewnątrzwspólnotowa dostawa towarów – stawka 0% (art. 42 ustawy o VAT)':
    'Intra-Community supply of goods – VAT exempt 0% (Art. 138 Directive 2006/112/EC, Art. 42 Polish VAT Act)',
  'Eksport towarów – stawka 0% (art. 41 ust. 4 ustawy o VAT)':
    'Export of goods – 0% VAT (Art. 146 Directive 2006/112/EC, Art. 41(4) Polish VAT Act)',
  'Usługa opodatkowana w kraju nabywcy (art. 28b ustawy o VAT, art. 196 dyrektywy 2006/112/WE)':
    'Reverse charge – service taxable in the customer’s country (Art. 44 and 196 Directive 2006/112/EC)',
  'Usługa niepodlegająca opodatkowaniu na terytorium Polski (art. 28b ustawy o VAT)':
    'Service outside the scope of Polish VAT (Art. 28b Polish VAT Act)',
  'kurs wpisany ręcznie': 'manually entered rate',
  'kurs z faktury pierwotnej': 'rate of the original invoice',
  'kurs średni NBP z dnia': 'NBP average rate of',
  tabela: 'table',
  'Zeskanuj kod w aplikacji swojego banku (płatność kodem QR) – dane przelewu wypełnią się same. Albo otwórz link:':
    'Scan the code in your banking app – the transfer details will fill in automatically. Or open the link:',
  'Zeskanuj kod telefonem albo otwórz link z danymi do przelewu:':
    'Scan the code with your phone or open the link with the payment details:',
  'Wystawiono w MiSK – Moja Interaktywna Super Księgowa': 'Issued with MiSK – Moja Interaktywna Super Księgowa',
  'Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.':
    'Scan the code to verify the invoice in the Polish National e-Invoice System (KSeF).',
  'kurs średni NBU z dnia': 'NBU official rate of',
  'Експорт товарів – ставка ПДВ 0% (пп. 195.1.1 ст. 195 ПКУ)':
    'Export of goods – 0% VAT (Art. 195.1.1 Tax Code of Ukraine)',
  'Послуга нерезиденту – не є обʼєктом оподаткування ПДВ в Україні (п. 186.3 ст. 186 ПКУ)':
    'Service to a non-resident – outside the scope of Ukrainian VAT (Art. 186.3 Tax Code of Ukraine)',
  'Постачання товарів нерезиденту': 'Supply of goods to a non-resident',
  'Податок сплачує покупець': 'Reverse charge',
  'без ПДВ': 'no VAT',
  'звільнено від ПДВ': 'VAT exempt',
  'не обʼєкт ПДВ': 'outside the scope of VAT',
}

/** Etykiety faktury: polski → czeski. */
export const INVOICE_LABELS_CS: Record<string, string> = {
  // nowy wygląd faktury
  'Nazwa towaru lub usługi': 'Název zboží nebo služby',
  'Cena netto': 'Cena bez DPH',
  'Cena brutto': 'Cena s DPH',
  'Wartość netto': 'Základ',
  'Kwota VAT': 'Částka DPH',
  'Wartość brutto': 'Celkem s DPH',
  'Razem brutto słownie': 'Celkem s DPH slovy',
  'Szczegóły płatności': 'Platební údaje',
  'Forma płatności': 'Způsob platby',
  'Status płatności': 'Stav platby',
  Opłacona: 'Uhrazeno',
  Nieopłacona: 'Neuhrazeno',
  'Częściowo opłacona': 'Částečně uhrazeno',
  Waluta: 'Měna',
  'Numer konta': 'Číslo účtu',
  'Tytuł przelewu': 'Zpráva pro příjemce',
  Uwagi: 'Poznámky',
  'Weryfikacja w KSeF': 'Ověření v KSeF',
  DUPLIKAT: 'DUPLIKÁT',
  // rodzaje faktur
  'Faktura VAT': 'Faktura – daňový doklad',
  'Faktura korygująca': 'Opravný daňový doklad',
  'Korekta faktury zaliczkowej': 'Opravný doklad k zálohové faktuře',
  'Korekta faktury końcowej': 'Opravný doklad ke konečné faktuře',
  'Faktura zaliczkowa': 'Zálohová faktura',
  'Faktura końcowa (rozliczeniowa)': 'Konečná (vyúčtovací) faktura',
  'Faktura uproszczona': 'Zjednodušený daňový doklad',
  'Faktura proforma': 'Proforma faktura',
  // nagłówek
  'SZKIC – bez numeru': 'NÁVRH – bez čísla',
  'Numer KSeF': 'Číslo KSeF',
  ANULOWANA: 'STORNOVÁNO',
  'Data wystawienia': 'Datum vystavení',
  'Miejsce wystawienia': 'Místo vystavení',
  'Data sprzedaży': 'Datum uskutečnění plnění',
  'Data otrzymania zaliczki': 'Datum přijetí zálohy',
  // korekta
  'Korekta faktury': 'Oprava faktury',
  'z dnia': 'ze dne',
  Przyczyna: 'Důvod',
  'Przed korektą': 'Před opravou',
  'Po korekcie': 'Po opravě',
  // strony
  Sprzedawca: 'Prodávající',
  Nabywca: 'Kupující',
  NIP: 'DIČ',
  'VAT UE': 'DIČ EU',
  'Nr identyfikacyjny': 'Identifikační číslo',
  'Nr BDO': 'Číslo BDO',
  'Nr EORI': 'Číslo EORI',
  'Podmiot trzeci': 'Třetí strana',
  'Nr klienta': 'Číslo zákazníka',
  'Umowa nr': 'Smlouva č.',
  'Zamówienie nr': 'Objednávka č.',
  tel: 'Tel.',
  '(dane firmy pojawią się po wystawieniu)': '(údaje firmy se zobrazí po vystavení)',
  // pozycje
  Zamówienie: 'Objednávka',
  'Pozycje zamówienia': 'Položky objednávky',
  'Lp.': 'Č.',
  Nazwa: 'Název',
  Ilość: 'Množství',
  'J.m.': 'MJ',
  Cena: 'Jedn. cena',
  Rabat: 'Sleva',
  Netto: 'Bez DPH',
  VAT: 'DPH',
  Brutto: 'S DPH',
  // podsumowanie
  Stawka: 'Sazba DPH',
  'Różnica wg stawki': 'Rozdíl podle sazby',
  'Zaliczka wg stawki': 'Záloha podle sazby',
  'Pozostało wg stawki': 'Zbývá podle sazby',
  Razem: 'Celkem',
  'Wartość zamówienia brutto': 'Hodnota objednávky s DPH',
  'Otrzymana zaliczka': 'Přijatá záloha',
  'Wartość zamówienia brutto po korekcie': 'Hodnota objednávky s DPH po opravě',
  'Zaliczka przed korektą': 'Záloha před opravou',
  'Zaliczka po korekcie': 'Záloha po opravě',
  'Pozostało do zapłaty przed korektą': 'Zbývá uhradit před opravou',
  'Pozostało do zapłaty po korekcie': 'Zbývá uhradit po opravě',
  Zaliczka: 'Záloha',
  faktura: 'faktura',
  z: 'ze dne',
  Kurs: 'Kurz',
  'VAT w PLN': 'DPH v PLN',
  // płatność
  'Sposób płatności': 'Způsob platby',
  'Termin płatności': 'Datum splatnosti',
  Konto: 'Bankovní účet',
  'Mechanizm podzielonej płatności': 'Mechanismus rozdělené platby (split payment)',
  'Odwrotne obciążenie': 'Přenesení daňové povinnosti (reverse charge)',
  np: 'nepodléhá',
  oo: 'PDP',
  'Procedura OSS': 'Režim jednoho správního místa (OSS)',
  'Podstawa zwolnienia z VAT': 'Důvod osvobození od DPH',
  'Do zapłaty': 'K úhradě',
  'Do zwrotu': 'K vrácení',
  Zapłacono: 'Zaplaceno',
  Słownie: 'Slovy',
  // sposoby płatności
  Przelew: 'Bankovní převod',
  Gotówka: 'Hotově',
  Karta: 'Kartou',
  Kompensata: 'Zápočet',
  Inna: 'Jiný',
  // stawki VAT (opisy)
  '0% (kraj)': '0% (tuzemsko)',
  '0% WDT': '0% dodání zboží do jiného členského státu',
  '0% eksport': '0% vývoz',
  'zw (zwolnione)': 'zw (osvobozeno)',
  'np (poza krajem)': 'np (nepodléhá polské DPH)',
  'np (usługi art. 100 ust. 1 pkt 4)': 'np (služby, přenesení daňové povinnosti v jiném státě EU)',
  'marża (procedura marży)': 'Zvláštní režim (přirážka)',
  'oo (odwrotne obciążenie)': 'oo (přenesení daňové povinnosti)',
  '22% (dawna)': '22%',
  '7% (dawna)': '7%',
  // stopka
  'Zapłać szybko': 'Zaplatit rychle',
  // sprzedaż zagraniczna: adnotacje i kurs
  'Wewnątrzwspólnotowa dostawa towarów – stawka 0% (art. 42 ustawy o VAT)':
    'Dodání zboží do jiného členského státu – osvobozeno 0% (čl. 138 směrnice 2006/112/ES)',
  'Eksport towarów – stawka 0% (art. 41 ust. 4 ustawy o VAT)': 'Vývoz zboží – 0% (čl. 146 směrnice 2006/112/ES)',
  'Usługa opodatkowana w kraju nabywcy (art. 28b ustawy o VAT, art. 196 dyrektywy 2006/112/WE)':
    'Daň odvede zákazník – služba zdanitelná v zemi příjemce (čl. 44 a 196 směrnice 2006/112/ES)',
  'Usługa niepodlegająca opodatkowaniu na terytorium Polski (art. 28b ustawy o VAT)':
    'Služba nepodléhající polské DPH (čl. 28b polského zákona o DPH)',
  'kurs wpisany ręcznie': 'ručně zadaný kurz',
  'kurs z faktury pierwotnej': 'kurz původní faktury',
  'kurs średni NBP z dnia': 'střední kurz NBP ze dne',
  tabela: 'tabulka',
  'Wystawiono w MiSK – Moja Interaktywna Super Księgowa': 'Vystaveno v MiSK – Moja Interaktywna Super Księgowa',
  'Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.':
    'Naskenujte kód a ověřte fakturu v polském systému e-faktur KSeF.',
  'kurs średni NBU z dnia': 'oficiální kurz NBU ze dne',
  'Експорт товарів – ставка ПДВ 0% (пп. 195.1.1 ст. 195 ПКУ)':
    'Vývoz zboží – 0 % DPH (čl. 195.1.1 daňového zákoníku Ukrajiny)',
  'Послуга нерезиденту – не є обʼєктом оподаткування ПДВ в Україні (п. 186.3 ст. 186 ПКУ)':
    'Služba nerezidentovi – nepodléhá ukrajinské DPH (čl. 186.3 daňového zákoníku Ukrajiny)',
  'Постачання товарів нерезиденту': 'Dodání zboží nerezidentovi',
  'Податок сплачує покупець': 'Daň odvede zákazník',
  'без ПДВ': 'bez DPH',
  'звільнено від ПДВ': 'osvobozeno od DPH',
  'не обʼєкт ПДВ': 'nepodléhá DPH',
}

const LABELS: Record<SecondLanguage, Record<string, string>> = {
  de: INVOICE_LABELS_DE,
  en: INVOICE_LABELS_EN,
  cs: INVOICE_LABELS_CS,
}

/** Etykieta w drugim języku (lub null, gdy brak tłumaczenia albo jest identyczna). */
export function labelIn(pl: string, lang: SecondLanguage | null): string | null {
  if (!lang) return null
  const t = LABELS[lang][pl]
  return t && t !== pl ? t : null
}

/** Niemiecka etykieta (zgodność wsteczna). */
export function labelDe(pl: string): string | null {
  return labelIn(pl, 'de')
}

/** „Sprzedawca / Verkäufer” albo samo „Sprzedawca”, gdy faktura jest tylko po polsku. */
export function biLabel(pl: string, lang: SecondLanguage | null): string {
  const t = labelIn(pl, lang)
  return t ? `${pl} / ${t}` : pl
}

/** Etykieta w języku `l` ('home' = język kraju wersji; brak tłumaczenia = tekst kraju). */
export function labelInLang(pl: string, l: PrintLang): string {
  if (l === 'home') return homeLabel(pl)
  return LABELS[l][pl] ?? homeLabel(pl)
}

/** Etykieta w głównym języku wydruku. */
export function docMain(pl: string, d: DocLang): string {
  return labelInLang(pl, d.primary)
}

/** Etykieta w drugim języku (tylko faktura dwujęzyczna; null, gdy brak albo identyczna). */
export function docSecond(pl: string, d: DocLang): string | null {
  if (!d.second) return null
  const t = LABELS[d.second][pl]
  return t && t !== docMain(pl, d) ? t : null
}

/** „Sprzedawca / Seller” (dwujęzyczna), „Seller” (tylko EN) albo „Sprzedawca”. */
export function docBi(pl: string, d: DocLang): string {
  const second = docSecond(pl, d)
  return second ? `${docMain(pl, d)} / ${second}` : docMain(pl, d)
}

/** Kwota słownie w drugim języku faktury. */
export function amountInWordsIn(v: number, currency: string, lang: SecondLanguage): string {
  const abs = Math.abs(Math.round(v * 100) / 100)
  const whole = Math.floor(abs)
  const cents = Math.round((abs - whole) * 100)
  const words = lang === 'de' ? numberToWordsDe(whole) : lang === 'en' ? numberToWordsEn(whole) : numberToWordsCs(whole)
  const minus = v < 0 ? (lang === 'cs' ? 'mínus ' : 'minus ') : ''
  return `${minus}${words} ${currency} ${String(cents).padStart(2, '0')}/100`
}

// ── Kwota słownie po niemiecku ────────────────────────────────────────────────
const ONES = [
  '',
  'eins',
  'zwei',
  'drei',
  'vier',
  'fünf',
  'sechs',
  'sieben',
  'acht',
  'neun',
  'zehn',
  'elf',
  'zwölf',
  'dreizehn',
  'vierzehn',
  'fünfzehn',
  'sechzehn',
  'siebzehn',
  'achtzehn',
  'neunzehn',
]
const TENS = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig', 'sechzig', 'siebzig', 'achtzig', 'neunzig']

function below1000(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  let s = h ? `${h === 1 ? 'ein' : ONES[h]}hundert` : ''
  if (r < 20) s += r === 1 ? 'eins' : ONES[r]
  else {
    const o = r % 10
    s += (o ? `${o === 1 ? 'ein' : ONES[o]}und` : '') + TENS[Math.floor(r / 10)]
  }
  return s
}

/** Liczba całkowita słownie po niemiecku, np. 1234 → „eintausendzweihundertvierunddreißig”. */
export function numberToWordsDe(n: number): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'null'
  const parts: string[] = []
  const billions = Math.floor(n / 1e9)
  const millions = Math.floor((n % 1e9) / 1e6)
  const thousands = Math.floor((n % 1e6) / 1e3)
  const rest = n % 1e3
  if (billions) parts.push(billions === 1 ? 'eine Milliarde' : `${below1000(billions)} Milliarden`)
  if (millions) parts.push(millions === 1 ? 'eine Million' : `${below1000(millions)} Millionen`)
  let tail = ''
  if (thousands) tail += `${thousands === 1 ? 'ein' : below1000(thousands)}tausend`
  if (rest) tail += below1000(rest)
  if (tail) parts.push(tail)
  return parts.join(' ')
}

export function amountInWordsDe(v: number, currency = 'UAH'): string {
  const abs = Math.abs(Math.round(v * 100) / 100)
  const whole = Math.floor(abs)
  const cents = Math.round((abs - whole) * 100)
  return `${v < 0 ? 'minus ' : ''}${numberToWordsDe(whole)} ${currency} ${String(cents).padStart(2, '0')}/100`
}

// ── Kwota słownie po angielsku ────────────────────────────────────────────────
const EN_ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
]
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function below1000En(n: number): string {
  const h = Math.floor(n / 100)
  const r = n % 100
  const out: string[] = []
  if (h) out.push(`${EN_ONES[h]} hundred`)
  if (r && r < 20) out.push(EN_ONES[r])
  else if (r) out.push(EN_TENS[Math.floor(r / 10)] + (r % 10 ? `-${EN_ONES[r % 10]}` : ''))
  return out.join(' ')
}

/** Liczba całkowita słownie po angielsku, np. 1234 → „one thousand two hundred thirty-four”. */
export function numberToWordsEn(n: number): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'zero'
  const parts: string[] = []
  const scales: [number, string][] = [
    [1e9, 'billion'],
    [1e6, 'million'],
    [1e3, 'thousand'],
  ]
  for (const [size, name] of scales) {
    const k = Math.floor(n / size) % 1000
    if (k) parts.push(`${below1000En(k)} ${name}`)
  }
  if (n % 1000) parts.push(below1000En(n % 1000))
  return parts.join(' ')
}

// ── Kwota słownie po czesku ───────────────────────────────────────────────────
const CS_ONES = [
  '',
  'jedna',
  'dva',
  'tři',
  'čtyři',
  'pět',
  'šest',
  'sedm',
  'osm',
  'devět',
  'deset',
  'jedenáct',
  'dvanáct',
  'třináct',
  'čtrnáct',
  'patnáct',
  'šestnáct',
  'sedmnáct',
  'osmnáct',
  'devatenáct',
]
const CS_TENS = ['', '', 'dvacet', 'třicet', 'čtyřicet', 'padesát', 'šedesát', 'sedmdesát', 'osmdesát', 'devadesát']
const CS_HUNDREDS = [
  '',
  'sto',
  'dvě stě',
  'tři sta',
  'čtyři sta',
  'pět set',
  'šest set',
  'sedm set',
  'osm set',
  'devět set',
]

/** gender: 'm' (tisíc, milion), 'f' (miliarda), 'n' (samo liczenie: „jedna”, „dva”). */
function below1000Cs(n: number, gender: 'm' | 'f' | 'n' = 'n'): string {
  const out: string[] = []
  const h = Math.floor(n / 100)
  const r = n % 100
  const unit = (u: number) =>
    u === 1 ? (gender === 'm' ? 'jeden' : 'jedna') : u === 2 && gender === 'f' ? 'dvě' : CS_ONES[u]
  if (h) out.push(CS_HUNDREDS[h])
  if (r && r < 20) out.push(r < 3 ? unit(r) : CS_ONES[r])
  else if (r) {
    out.push(CS_TENS[Math.floor(r / 10)])
    if (r % 10) out.push(r % 10 < 3 ? unit(r % 10) : CS_ONES[r % 10])
  }
  return out.join(' ')
}

function csForm(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one
  return n >= 2 && n <= 4 ? few : many
}

/** Liczba całkowita słownie po czesku, np. 1234 → „jeden tisíc dvě stě třicet čtyři”. */
export function numberToWordsCs(n: number): string {
  n = Math.floor(Math.abs(n))
  if (n === 0) return 'nula'
  const parts: string[] = []
  const bil = Math.floor(n / 1e9) % 1000
  const mil = Math.floor(n / 1e6) % 1000
  const th = Math.floor(n / 1e3) % 1000
  const rest = n % 1000
  if (bil) parts.push(`${below1000Cs(bil, 'f')} ${csForm(bil, 'miliarda', 'miliardy', 'miliard')}`)
  if (mil) parts.push(`${below1000Cs(mil, 'm')} ${csForm(mil, 'milion', 'miliony', 'milionů')}`)
  if (th) parts.push(`${below1000Cs(th, 'm')} ${csForm(th, 'tisíc', 'tisíce', 'tisíc')}`)
  if (rest) parts.push(below1000Cs(rest))
  return parts.join(' ')
}
