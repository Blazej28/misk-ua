import { getNbuRate } from './nbu'
import { FT_RATE_SOURCE } from './foreign-trade-country'

/**
 * Курс валюти для рахунку та для оплати у валюті – джерело залежить від країни версії.
 * UA: офіційний курс НБУ на дату (п. 188.1 ст. 188 ПКУ; курсові різниці – П(С)БО 21). Викликати на сервері.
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
