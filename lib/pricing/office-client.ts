/**
 * Firma prowadzona przez biuro rachunkowe w MiSK (albo z polecenia biura): stały rabat równy cenie najniższego
 * płatnego pakietu (Firma), więc Firma kosztuje 0 zł, a w wyższych pakietach klient płaci resztę. Ta sama liczba
 * w cenniku, na ekranie „Pakiet MiSK” i na fakturze za pakiet (packageCharge).
 */
export const OFFICE_CLIENT_DISCOUNT = 129

/** „Własna księgowa” to firma bez biura: cena z cennika, bez obniżki. */
export const hasOfficeClientPrice = (packageCode: string, price: number) =>
  price > 0 && packageCode !== 'wlasna_ksiegowa'

/** Cena pakietu dla firmy prowadzonej przez biuro rachunkowe. */
export const withOfficeDiscount = (price: number) =>
  Math.max(0, Math.round((price - OFFICE_CLIENT_DISCOUNT) * 100) / 100)

/** Jedno zdanie dla biura: ile płaci jego klient. */
export const OFFICE_CLIENT_PRICE_TEXT = `Twój klient płaci za swój pakiet o ${OFFICE_CLIENT_DISCOUNT} zł mniej, więc pakiet Firma ma za 0 zł.`
