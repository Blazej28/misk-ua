/**
 * Przechowalnia opon – ustawienia kraju tej wersji programu (PL).
 * Kod modułu jest wspólny dla PL, SK i UA; różnią się tylko ten plik i texts.ts.
 */
import {
  APP_LOCALE,
  APP_TIME_ZONE,
  DEFAULT_VAT_RATE,
  HOME_CURRENCY,
  PHONE_CC,
  PHONE_LOCAL_DIGITS,
  SIMPLE_VAT_RATES,
} from '@/lib/country'

export const COUNTRY = {
  code: 'UA',
  locale: 'uk-UA',
  timeZone: APP_TIME_ZONE,
  currency: 'UAH',
  /** Stawki VAT do wyboru przy opłatach (jak na fakturach). */
  vatRates: ['20', '14', '7', '0'] as string[],
  defaultVat: '20',
  /** Numer kierunkowy i długość numeru krajowego (do SMS i linków WhatsApp). */
  phoneCc: PHONE_CC,
  phoneLocalDigits: PHONE_LOCAL_DIGITS,
  /** SMSAPI: wysyłka automatycznych SMS, gdy na serwerze jest SMSAPI_TOKEN. */
  smsApiUrl: 'https://api.smsapi.com/sms.do',
  /** Minimalna prawna głębokość bieżnika (mm). */
  legalMinTread: 1.6,
  numberPrefix: 'КШ',
  /** Domyślne terminy przypomnień sezonowych (MM-DD) i zalecane progi bieżnika (mm). */
  springReminder: '03-15',
  autumnReminder: '10-15',
  minTreadSummer: 3,
  minTreadWinter: 4,
  unit: 'компл.',
}

export function money(v: number | string | null | undefined): string {
  const n = Number(v ?? 0)
  return new Intl.NumberFormat(COUNTRY.locale, { style: 'currency', currency: COUNTRY.currency }).format(
    Number.isFinite(n) ? n : 0,
  )
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(COUNTRY.locale, { timeZone: COUNTRY.timeZone })
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString(COUNTRY.locale, {
        timeZone: COUNTRY.timeZone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleTimeString(COUNTRY.locale, { timeZone: COUNTRY.timeZone, hour: '2-digit', minute: '2-digit' })
}
