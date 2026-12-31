import { IW_SPLIT_THRESHOLD } from './invoice-wa-texts'
import { APP_LOCALE, CURRENCY_SYMBOL, HOME_CURRENCY } from '@/lib/country'

/**
 * Podpowiedzi i kontrole faktury walutowej i MPP. Bez zależności serwerowych –
 * używa ich edytor i buildInvoice.
 */

/**
 * faktura dla firmy (NIP) powyżej progu MPP (15 000 zł brutto, po kursie dla waluty) bez zaznaczonego
 * „Mechanizmu podzielonej płatności”. Obowiązek zależy od towarów (załącznik nr 15), więc to podpowiedź, nie blokada.
 */
export function mppHint(p: {
  gross: number
  currency: string
  rate: number | null
  buyerIdType: string | null | undefined
  buyerNip: string | null | undefined
  splitPayment: boolean
}): string | null {
  if (IW_SPLIT_THRESHOLD === null || p.splitPayment) return null
  if (p.buyerIdType !== 'NIP' || !String(p.buyerNip ?? '').replace(/\D/g, '')) return null
  const grossPln = p.currency === HOME_CURRENCY ? p.gross : p.rate ? p.gross * p.rate : null
  if (grossPln === null || !(grossPln > IW_SPLIT_THRESHOLD)) return null
  return `Faktura dla firmy powyżej ${IW_SPLIT_THRESHOLD.toLocaleString(APP_LOCALE)} ${CURRENCY_SYMBOL} brutto: jeśli są na niej towary lub usługi z załącznika nr 15 do ustawy o VAT, zaznacz „Mechanizm podzielonej płatności” (MPP jest wtedy obowiązkowy).`
}

const dayMs = 86_400_000
/** Najstarszy dopuszczalny kurs НБУ: z dnia operacji, z zapasem na długie weekendy i święta. */
export const RATE_MAX_AGE_DAYS = 10

/** Grupa FA stawki „0% WDT” (lib/invoicing/vat.ts). */
const WDT_GROUP = '6_2'

/** Faktura wyłącznie z pozycjami „0% WDT” (wewnątrzwspólnotowa dostawa towarów). */
export function isWdtOnly(groups: readonly string[]): boolean {
  return groups.length > 0 && groups.every(g => g === WDT_GROUP)
}

/**
 * obowiązek podatkowy przy WDT – z chwilą wystawienia faktury, nie później niż 15. dnia miesiąca
 * następującego po miesiącu dostawy (art. 20 ust. 1 ustawy o VAT). Bez daty dostawy – data wystawienia.
 */
export function wdtTaxPoint(issueDate: string, saleDate: string | null | undefined): string {
  if (!saleDate || !/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) return issueDate
  const y = Number(saleDate.slice(0, 4))
  const m = Number(saleDate.slice(5, 7))
  const limit = m === 12 ? `${y + 1}-01-15` : `${y}-${String(m + 1).padStart(2, '0')}-15`
  return issueDate < limit ? issueDate : limit
}

/**
 * Dzień, na który ma być kurs НБУ: data powstania zobowiązania podatkowego (п. 187.1, п. 188.1 ПКУ),
 * czyli wcześniejsza z dat: operacja (sprzedaż) albo wystawienie rachunku.
 */
export function rateReferenceDate(p: {
  saleDate: string | null | undefined
  issueDate: string
  wdt?: boolean
}): string {
  const taxPoint = p.saleDate || p.issueDate
  return taxPoint < p.issueDate ? taxPoint : p.issueDate
}

/** Czy zapisany kurs НБУ jest z właściwego dnia (z dnia operacji, a nie z dnia po niej ani sprzed wielu dni). */
export function rateDateError(p: {
  rateDate: string | null | undefined
  saleDate: string | null | undefined
  issueDate: string
  wdt?: boolean
}): string | null {
  if (!p.rateDate || !/^\d{4}-\d{2}-\d{2}$/.test(p.rateDate) || !/^\d{4}-\d{2}-\d{2}$/.test(p.issueDate)) return null
  if (p.saleDate && !/^\d{4}-\d{2}-\d{2}$/.test(p.saleDate)) return null
  const ref = rateReferenceDate(p)
  const age = (Date.parse(`${ref}T12:00:00Z`) - Date.parse(`${p.rateDate}T12:00:00Z`)) / dayMs
  if (age >= 0 && age <= RATE_MAX_AGE_DAYS) return null
  return `Курс НБУ за ${p.rateDate} не відповідає даті операції ${ref} (має бути курс на цю дату). Завантажте курс ще раз.`
}
