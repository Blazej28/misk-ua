/**
 * Kraj tej instalacji MiSK. Repozytorium misk-ua to wersja ukraińska.
 *
 * Kopie krajowe (misk-sk, misk-ua, misk-be) mają plik o tej samej nazwie i tych samych eksportach
 * (`APP_COUNTRY`, `HOME_CURRENCY`, `CURRENCY_SYMBOL`), więc kod wspólny, który z nich korzysta,
 * przenosi się przy synchronizacji bez zmian. Logika ukraińska siedzi w `lib/country/ua/`.
 */

export const APP_COUNTRY = 'UA' as const
export const IS_UA: boolean = true
export type AppCountry = typeof APP_COUNTRY

/** Kraj domowy: domyślny kraj odbiorcy, dostawcy i firmy. Zamiast wpisanego na sztywno 'PL'. */
export const HOME_COUNTRY: string = APP_COUNTRY
/** Adres tej wersji, gdy brak NEXT_PUBLIC_APP_URL (linki w mailach i wiadomościach). Nigdy adres innego kraju. */
export const APP_HOME_URL = 'https://ua.misk.work'

/** Waluta krajowa: kwoty „w walucie krajowej” (kolumny *_pln) i faktury bez kursu. */
export const HOME_CURRENCY: string = 'UAH'
/** Symbol waluty krajowej w tekstach. */
export const CURRENCY_SYMBOL: string = 'грн'
/** Format liczb, kwot i dat. */
export const APP_LOCALE: string = 'uk-UA'
/** Strefa czasowa, w której pokazujemy godziny i liczymy „dziś”. */
export const APP_TIME_ZONE: string = 'Europe/Kyiv'
/** Numer kierunkowy kraju (SMS, linki WhatsApp) i długość numeru krajowego. */
export const PHONE_CC: string = '380'
export const PHONE_LOCAL_DIGITS: number = 9

/** Podstawowe stawki ПДВ do prostych wyborów (чеки, sklep, opłaty); pełna lista: lib/invoicing/home-currency.ts. */
export const SIMPLE_VAT_RATES: readonly string[] = ['20', '14', '7', '0', 'bez']
/** Stawka domyślna, gdy nikt jej nie podał. */
export const DEFAULT_VAT_RATE: string = '20'
