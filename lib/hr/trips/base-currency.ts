import { getNbuRate } from '@/lib/invoicing/nbu'
import { round2 } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

/** Waluta rozliczenia delegacji w tej wersji i przeliczenie kursem НБУ na dzień dokumentu. */
export const BASE_CURRENCY = 'UAH'
const r2 = (n: number) => Math.round(n * 100) / 100

export async function toBase(amount: number, currency: string, date: string | null): Promise<number> {
  if (!amount) return 0
  if (!currency || currency === BASE_CURRENCY) return round2(amount)
  try {
    const r = await getNbuRate(currency, date ?? todayInCountry())
    return r2(amount * r.rate)
  } catch {
    return 0
  }
}
