/**
 * Obrazek podglądu linku (Facebook, WhatsApp, LinkedIn, Messenger…): 1200×630 JPG (public/images/og/).
 * Polska wersja ma dwie karty, zależnie od tego, czyj to link:
 * - 'biuro' – www.misk.work (strona główna PL, /dla-biur, /funkcje): „MiSK – mniej gonienia klientów”, dla księgowych i biur,
 * - 'firma' – mojasuperksiegowa.pl i strony dla firm: „MiSK – Twój portfel biznesowy”.
 * Inne języki: misk-<lang>.jpg z hasłem „Twój portfel biznesowy” w języku strony.
 * Zawsze pełny adres na www.misk.work – misk.work przekierowuje na www, a roboty podglądu
 * nie zawsze idą za przekierowaniem obrazka. Pliki /images/* na misk.work nie są przekierowywane (next.config).
 */
export const OG_IMAGE_ORIGIN = 'https://www.misk.work'

export type OgLang = 'pl' | 'sk' | 'ua' | 'ru' | 'en'
export type OgAudience = 'biuro' | 'firma'

/** Hasło na karcie PL – też tekst alternatywny obrazka. */
export const OG_SLOGAN: Record<OgAudience, string> = {
  biuro: 'MiSK – mniej gonienia klientów',
  firma: 'MiSK – Twój portfel biznesowy',
}

/** Tekst alternatywny karty ukraińskiej (domyślnej w tym repo). */
const OG_SLOGAN_UA = 'MiSK – ваш бізнес-портфель'

export function ogImage(lang: OgLang = 'ua', alt?: string, audience: OgAudience = 'firma') {
  const file = lang === 'pl' ? `misk-pl-${audience}` : `misk-${lang}`
  return {
    url: `${OG_IMAGE_ORIGIN}/images/og/${file}.jpg`,
    width: 1200,
    height: 630,
    alt: alt ?? (lang === 'pl' ? OG_SLOGAN[audience] : OG_SLOGAN_UA),
    type: 'image/jpeg',
  }
}

/** Karta dla księgowych i biur rachunkowych (linki www.misk.work). */
export function ogImageBiuro() {
  return ogImage('pl', undefined, 'biuro')
}
