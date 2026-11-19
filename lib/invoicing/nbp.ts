/**
 * Kurs średni NBP (tabela A) z ostatniego dnia roboczego poprzedzającego datę
 * (art. 31a ustawy o VAT: dzień poprzedzający powstanie obowiązku podatkowego).
 * Wywoływać po stronie serwera.
 */

export interface NbpRate {
  currency: string
  rate: number
  /** Data publikacji kursu */
  date: string
  /** Numer tabeli, np. 225/A/NBP/2026 */
  table: string
}

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export async function getNbpRateBefore(currency: string, date: string): Promise<NbpRate> {
  const code = currency.toUpperCase()
  if (!/^[A-Z]{3}$/.test(code)) throw new Error('Nieprawidłowy kod waluty')
  if (code === 'PLN') return { currency: 'PLN', rate: 1, date, table: '' }
  const end = addDays(date, -1)
  const start = addDays(end, -10)
  const url = `https://api.nbp.pl/api/exchangerates/rates/a/${code.toLowerCase()}/${start}/${end}/?format=json`
  const res = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-store' })
  if (res.status === 404) throw new Error(`NBP nie ma kursu ${code} sprzed ${date}`)
  if (!res.ok) throw new Error(`NBP odpowiedział błędem ${res.status}`)
  const json = (await res.json()) as { rates: { no: string; effectiveDate: string; mid: number }[] }
  const last = json.rates?.[json.rates.length - 1]
  if (!last) throw new Error(`Brak kursu ${code} sprzed ${date}`)
  return { currency: code, rate: last.mid, date: last.effectiveDate, table: last.no }
}

export const CURRENCIES = ['PLN', 'EUR', 'USD', 'GBP', 'CHF', 'CZK', 'SEK', 'NOK', 'DKK', 'HUF', 'UAH', 'JPY', 'CAD', 'AUD']
