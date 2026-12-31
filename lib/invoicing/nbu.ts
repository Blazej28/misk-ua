/**
 * MiSK Україна: офіційний курс гривні НБУ (bank.gov.ua) na wskazany dzień.
 * ПКУ п. 188.1 / 198.3: suma w walucie obcej przeliczana po kursie НБУ na dzień powstania
 * zobowiązania podatkowego (pierwsza подія), więc kurs bierzemy z tego samego dnia, nie z dnia poprzedniego.
 * НБУ ustala kurs na każdy dzień kalendarzowy (weekendy i święta – kurs z ostatniego dnia roboczego).
 * Wywoływać po stronie serwera.
 */
import { HOME_CURRENCY } from './home-currency'

export interface FxRate {
  currency: string
  /** гривень za 1 jednostkę waluty */
  rate: number
  /** Dzień, na który НБУ ustaliło kurs */
  date: string
  /** Źródło kursu (wydruk faktury), np. „НБУ 08.12.2026” */
  table: string
}

/** Kurs НБУ waluty na dzień `date` (YYYY-MM-DD). */
export async function getNbuRate(currency: string, date: string): Promise<FxRate> {
  const code = currency.toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('Невірний код валюти')
  if (code === HOME_CURRENCY) return { currency: code, rate: 1, date, table: '' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Невірна дата')
  const url = `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=${code}&date=${date.replace(/-/g, '')}&json`
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`НБУ відповів помилкою ${res.status}`)
  const json = (await res.json()) as { cc?: string; rate?: number; exchangedate?: string }[]
  const row = Array.isArray(json) ? json.find(r => r.cc === code) : undefined
  if (!row || !(Number(row.rate) > 0)) throw new Error(`НБУ не має курсу ${code} на ${date}`)
  const [d, m, y] = String(row.exchangedate ?? '').split('.')
  const rateDate = y && m && d ? `${y}-${m}-${d}` : date
  return { currency: code, rate: Number(row.rate), date: rateDate, table: `НБУ ${row.exchangedate ?? ''}`.trim() }
}

/** Waluty w formularzach: гривня na początku. */
export const CURRENCIES = [
  'UAH',
  'EUR',
  'USD',
  'PLN',
  'GBP',
  'CHF',
  'CZK',
  'SEK',
  'NOK',
  'DKK',
  'HUF',
  'JPY',
  'CAD',
  'AUD',
]
