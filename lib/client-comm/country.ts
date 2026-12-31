import { APP_LOCALE, APP_TIME_ZONE } from '@/lib/country'

/**
 * Komunikacja z klientami – ustawienia kraju tej wersji programu (PL). Jedyny plik (obok texts.ts) różny w PL/SK/UA.
 */
export const CC_COUNTRY = {
  code: 'UA',
  locale: 'uk-UA',
  timeZone: APP_TIME_ZONE,
  currency: 'UAH',
  /** Numer kierunkowy i długość numeru krajowego klienta. */
  phoneCc: '380',
  phoneLocalDigits: 9,
  /** SMSAPI (bramka SMS używana już w przechowalni opon i kurierach). */
  smsApiUrl: 'https://api.smsapi.com/sms.do',
  /** Język zatwierdzonych szablonów WhatsApp (kod Meta). */
  waTemplateLang: 'uk',
  /** Domyślne stawki szacunkowe (firma może je zmienić w ustawieniach) – za 1 wiadomość, w walucie wersji. */
  defaultPrices: { price_sms: 2.5, price_wa: 0, price_wa_template: 1.2 },
} as const
