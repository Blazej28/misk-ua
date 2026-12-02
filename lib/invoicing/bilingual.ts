/**
 * Faktura dwujęzyczna (polski + drugi język, na razie niemiecki).
 *
 * Treść faktury (nazwy, adresy, pozycje) zostaje taka, jak wpisano. Tłumaczymy tylko
 * stałe etykiety pól, np. „Sprzedawca / Verkäufer”. Polski tekst jest zawsze pierwszy,
 * bo faktura w KSeF i tak jest po polsku.
 */

export const INVOICE_LANGUAGES = [
  { code: 'pl', label: 'Tylko po polsku' },
  { code: 'pl-de', label: 'Dwujęzyczna: polski i niemiecki' },
] as const

export type InvoiceLanguage = (typeof INVOICE_LANGUAGES)[number]['code']

export function cleanInvoiceLanguage(v: unknown): InvoiceLanguage {
  return v === 'pl-de' ? 'pl-de' : 'pl'
}

/** Drugi język faktury dwujęzycznej (null = tylko polski). */
export function secondLanguage(v: unknown): 'de' | null {
  return cleanInvoiceLanguage(v) === 'pl-de' ? 'de' : null
}

/** Etykiety faktury: polski → niemiecki. */
export const INVOICE_LABELS_DE: Record<string, string> = {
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

/** Niemiecka etykieta (lub null, gdy brak tłumaczenia albo jest identyczna). */
export function labelDe(pl: string): string | null {
  const de = INVOICE_LABELS_DE[pl]
  return de && de !== pl ? de : null
}

/** „Sprzedawca / Verkäufer” albo samo „Sprzedawca”, gdy faktura jest tylko po polsku. */
export function biLabel(pl: string, lang: 'de' | null): string {
  if (!lang) return pl
  const de = labelDe(pl)
  return de ? `${pl} / ${de}` : pl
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

export function amountInWordsDe(v: number, currency = 'PLN'): string {
  const abs = Math.abs(Math.round(v * 100) / 100)
  const whole = Math.floor(abs)
  const cents = Math.round((abs - whole) * 100)
  return `${v < 0 ? 'minus ' : ''}${numberToWordsDe(whole)} ${currency} ${String(cents).padStart(2, '0')}/100`
}
