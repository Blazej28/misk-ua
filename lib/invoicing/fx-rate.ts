import { getNbuRate } from './nbu'
import { FT_RATE_SOURCE } from './foreign-trade-country'

/**
 * Kurs waluty do faktury i do wpłaty w walucie – źródło właściwe dla kraju wersji.
 * PL: kurs średni NBP (tabela A) z ostatniego dnia roboczego przed datą. Wywoływać po stronie serwera.
 */
export interface HomeRate {
  rate: number
  date: string
  table: string
  source: string
}

export async function fetchHomeRate(currency: string, date: string): Promise<HomeRate> {
  const r = await getNbuRate(currency, date)
  return { rate: r.rate, date: r.date, table: r.table, source: FT_RATE_SOURCE.code }
}
