import { getNbuRate } from '@/lib/invoicing/nbu'

/** Валюта розрахунку відряджень в UA-версії; перерахунок за курсом НБУ на дату документа. */
export const BASE_CURRENCY = 'UAH'

const r2 = (n: number) => Math.round(n * 100) / 100

export async function toBase(amount: number, currency: string, date: string | null): Promise<number> {
  if (!amount) return 0
  if (!currency || currency === BASE_CURRENCY) return r2(amount)
  try {
    const r = await getNbuRate(currency, date ?? new Date().toISOString().slice(0, 10))
    return r2(amount * r.rate)
  } catch {
    return 0
  }
}
