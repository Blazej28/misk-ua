/**
 * MiSK Україна: waluta krajowa i domyślna stawka ПДВ.
 * Wersja UA nie ma powiązania z Polską: faktury w гривнях (UAH), ПДВ 20%,
 * kurs walut obcych z НБУ (bank.gov.ua) na dzień powstania obowiązku podatkowego.
 */
export const HOME_CURRENCY = 'UAH'
export const HOME_CURRENCY_SHORT = 'грн'
/** Podstawowa stawka ПДВ (ст. 193 ПКУ). */
export const DEFAULT_VAT = '20'
/** Stawki ПДВ w formularzach: 20, 14, 7, 0 i „без ПДВ”. */
export const HOME_VAT_CODES = ['20', '14', '7', '0', 'bez'] as const

export const isHomeCurrency = (c?: string | null) => !c || c.toUpperCase() === HOME_CURRENCY
/** „грн” dla waluty krajowej, w innym razie kod waluty. */
export const currencyShort = (c?: string | null) => (isHomeCurrency(c) ? HOME_CURRENCY_SHORT : String(c).toUpperCase())
