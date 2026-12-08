/**
 * Faktura dwujęzyczna (polski + drugi język: niemiecki, angielski albo czeski).
 *
 * Treść faktury (nazwy, adresy, pozycje) zostaje taka, jak wpisano. Tłumaczymy tylko
 * stałe etykiety pól, np. „Sprzedawca / Verkäufer”, „Sprzedawca / Seller”, „Sprzedawca / Prodávající”.
 * Polski tekst jest zawsze pierwszy, bo faktura w KSeF i tak jest po polsku.
 * Waluty się nie zmieniają (PLN albo EUR jak dotąd) – język dotyczy tylko wydruku.
 */

export const INVOICE_LANGUAGES = [
  { code: 'pl', label: 'Tylko po polsku' },
  { code: 'pl-de', label: 'Dwujęzyczna: polski i niemiecki' },
  { code: 'pl-en', label: 'Dwujęzyczna: polski i angielski' },
  { code: 'pl-cs', label: 'Dwujęzyczna: polski i czeski' },
] as const

export type InvoiceLanguage = (typeof INVOICE_LANGUAGES)[number]['code']
export type SecondLanguage = 'de' | 'en' | 'cs'

const CODES: readonly string[] = INVOICE_LANGUAGES.map(l => l.code)

export function cleanInvoiceLanguage(v: unknown): InvoiceLanguage {
  return typeof v === 'string' && CODES.includes(v) ? (v as InvoiceLanguage) : 'pl'
}

/** Drugi język faktury dwujęzycznej (null = tylko polski). */
export function secondLanguage(v: unknown): SecondLanguage | null {
  const c = cleanInvoiceLanguage(v)
  return c === 'pl' ? null : (c.slice(3) as SecondLanguage)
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
  'Opłacona': 'Bezahlt',
  'Nieopłacona': 'Unbezahlt',
  'Częściowo opłacona': 'Teilweise bezahlt',
  'Waluta': 'Währung',
  'Numer konta': 'Kontonummer',
  'Tytuł przelewu': 'Verwendungszweck',
  'Uwagi': 'Anmerkungen',
  'Weryfikacja w KSeF': 'Prüfung im KSeF',
  'DUPLIKAT': 'DUPLIKAT',
  // rodzaje faktur
  'Faktura VAT': 'Rechnung',
  'Faktura korygująca': 'Korrekturrechnung',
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
  'без ПДВ': 'ohne USt.',
  'звільнено від ПДВ': 'steuerfrei',
  'не обʼєкт ПДВ': 'nicht steuerbar',
  'np (poza krajem)': 'np (nicht im Inland steuerbar)',
  'np (usługi art. 100 ust. 1 pkt 4)': 'np (Leistungen, Reverse Charge im EU-Ausland)',
  'marża (procedura marży)': 'Differenzbesteuerung',
  'oo (odwrotne obciążenie)': 'oo (Reverse Charge)',
  '22% (dawna)': '22%',
  '7% (dawna)': '7%',
  // stopka
  'Zapłać szybko': 'Schnell bezahlen',
  'Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.':
    'Scannen Sie den Code, um die Rechnung im polnischen KSeF-System zu prüfen.',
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
  'Opłacona': 'Paid',
  'Nieopłacona': 'Unpaid',
  'Częściowo opłacona': 'Partially paid',
  'Waluta': 'Currency',
  'Numer konta': 'Account number',
  'Tytuł przelewu': 'Transfer reference',
  'Uwagi': 'Notes',
  'Weryfikacja w KSeF': 'KSeF verification',
  'DUPLIKAT': 'DUPLICATE',
  // rodzaje faktur
  'Faktura VAT': 'VAT Invoice',
  'Faktura korygująca': 'Corrective Invoice',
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
  'без ПДВ': 'no VAT',
  'звільнено від ПДВ': 'VAT exempt',
  'не обʼєкт ПДВ': 'outside the scope of VAT',
  'np (poza krajem)': 'np (outside the scope of Polish VAT)',
  'np (usługi art. 100 ust. 1 pkt 4)': 'np (services, reverse charge in another EU country)',
  'marża (procedura marży)': 'Margin scheme',
  'oo (odwrotne obciążenie)': 'oo (reverse charge)',
  '22% (dawna)': '22%',
  '7% (dawna)': '7%',
  // stopka
  'Zapłać szybko': 'Pay now',
  'Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.':
    'Scan the code to verify the invoice in the Polish National e-Invoice System (KSeF).',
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
  'Opłacona': 'Uhrazeno',
  'Nieopłacona': 'Neuhrazeno',
  'Częściowo opłacona': 'Částečně uhrazeno',
  'Waluta': 'Měna',
  'Numer konta': 'Číslo účtu',
  'Tytuł przelewu': 'Zpráva pro příjemce',
  'Uwagi': 'Poznámky',
  'Weryfikacja w KSeF': 'Ověření v KSeF',
  'DUPLIKAT': 'DUPLIKÁT',
  // rodzaje faktur
  'Faktura VAT': 'Faktura – daňový doklad',
  'Faktura korygująca': 'Opravný daňový doklad',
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
  'без ПДВ': 'bez DPH',
  'звільнено від ПДВ': 'osvobozeno od DPH',
  'не обʼєкт ПДВ': 'nepodléhá DPH',
  'np (poza krajem)': 'np (nepodléhá polské DPH)',
  'np (usługi art. 100 ust. 1 pkt 4)': 'np (služby, přenesení daňové povinnosti v jiném státě EU)',
  'marża (procedura marży)': 'Zvláštní režim (přirážka)',
  'oo (odwrotne obciążenie)': 'oo (přenesení daňové povinnosti)',
  '22% (dawna)': '22%',
  '7% (dawna)': '7%',
  // stopka
  'Zapłać szybko': 'Zaplatit rychle',
  'Zeskanuj kod, aby sprawdzić fakturę w Krajowym Systemie e-Faktur.':
    'Naskenujte kód a ověřte fakturu v polském systému e-faktur KSeF.',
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
const ONES = ['', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn']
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
const EN_ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen']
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
  const scales: [number, string][] = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]
  for (const [size, name] of scales) {
    const k = Math.floor(n / size) % 1000
    if (k) parts.push(`${below1000En(k)} ${name}`)
  }
  if (n % 1000) parts.push(below1000En(n % 1000))
  return parts.join(' ')
}

// ── Kwota słownie po czesku ───────────────────────────────────────────────────
const CS_ONES = ['', 'jedna', 'dva', 'tři', 'čtyři', 'pět', 'šest', 'sedm', 'osm', 'devět', 'deset', 'jedenáct', 'dvanáct', 'třináct', 'čtrnáct', 'patnáct', 'šestnáct', 'sedmnáct', 'osmnáct', 'devatenáct']
const CS_TENS = ['', '', 'dvacet', 'třicet', 'čtyřicet', 'padesát', 'šedesát', 'sedmdesát', 'osmdesát', 'devadesát']
const CS_HUNDREDS = ['', 'sto', 'dvě stě', 'tři sta', 'čtyři sta', 'pět set', 'šest set', 'sedm set', 'osm set', 'devět set']

/** gender: 'm' (tisíc, milion), 'f' (miliarda), 'n' (samo liczenie: „jedna”, „dva”). */
function below1000Cs(n: number, gender: 'm' | 'f' | 'n' = 'n'): string {
  const out: string[] = []
  const h = Math.floor(n / 100)
  const r = n % 100
  const unit = (u: number) => (u === 1 ? (gender === 'm' ? 'jeden' : 'jedna') : u === 2 && gender === 'f' ? 'dvě' : CS_ONES[u])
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
