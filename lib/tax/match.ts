/**
 * Dopasowanie przelewów do US/ZUS z wyciągu do zobowiązań wyliczonych przez księgową.
 * Czysta logika (bez bazy), żeby dało się ją testować.
 */
import { noInvoiceReason } from '@/lib/bank/purchase-rank'
import { round2 } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

export type ObligationTaxType = 'VAT' | 'PIT' | 'PIT4' | 'CIT' | 'ZUS' | 'ZUS_SPOLKA' | 'PPK' | 'OTHER'

export interface TaxTxLike {
  id: string
  amount: number
  matched_amount?: number | null
  booking_date: string
  title: string | null
  counterparty_name: string | null
  status?: string | null
}

export interface ObligationLike {
  id: string
  month: string
  tax_type: string
  amount: number
  paid_amount: number
  sent_at?: string | null
}

export type PaymentState = 'unpaid' | 'partial' | 'paid' | 'overpaid'

/** Czy operacja to przelew do urzędu skarbowego albo ZUS (wydatek bez faktury). */
export function taxTxKind(tx: Pick<TaxTxLike, 'amount' | 'title' | 'counterparty_name'>): 'ZUS' | 'podatek' | null {
  if (!(tx.amount < 0)) return null
  const r = noInvoiceReason(tx)
  return r === 'ZUS' || r === 'podatek' ? r : null
}

const MONTHS: [RegExp, number][] = [
  [/STYCZE[ŃN]|STYCZNIA/, 1],
  [/LUTY|LUTEGO/, 2],
  [/MARZEC|MARCA/, 3],
  [/KWIECIE[ŃN]|KWIETNIA/, 4],
  [/\bMAJ\b|\bMAJA\b/, 5],
  [/CZERWIEC|CZERWCA/, 6],
  [/LIPIEC|LIPCA/, 7],
  [/SIERPIE[ŃN]|SIERPNIA/, 8],
  [/WRZESIE[ŃN]|WRZE[ŚS]NIA/, 9],
  [/PA[ŹZ]DZIERNIK/, 10],
  [/LISTOPAD/, 11],
  [/GRUDZIE[ŃN]|GRUDNIA/, 12],
]

const ym = (y: number, m: number) => `${y}-${String(m).padStart(2, '0')}`
const prevMonth = (date: string) => {
  const [y, m] = date.slice(0, 7).split('-').map(Number)
  return m === 1 ? ym(y - 1, 12) : ym(y, m - 1)
}

/**
 * Okres rozliczeniowy, którego dotyczy przelew:
 *  - z mikrorachunku: „26M09” (miesiąc), „26K03” (kwartał → ostatni miesiąc kwartału), „26R” pomijamy,
 *  - z tytułu: nazwa miesiąca („SKŁADKI ZUS ZA SIERPIEŃ”) – rok z daty przelewu,
 *  - inaczej: miesiąc przed datą przelewu (podatki i składki płaci się za poprzedni miesiąc).
 */
export function taxPeriod(tx: Pick<TaxTxLike, 'title' | 'booking_date'>): { month: string; guessed: boolean } {
  const t = (tx.title ?? '').toUpperCase()
  const m = t.match(/\b(\d{2})M(0[1-9]|1[0-2])\b/)
  if (m) return { month: ym(2000 + Number(m[1]), Number(m[2])), guessed: false }
  const k = t.match(/\b(\d{2})K0?([1-4])\b/)
  if (k) return { month: ym(2000 + Number(k[1]), Number(k[2]) * 3), guessed: false }
  const [by, bm] = tx.booking_date.slice(0, 7).split('-').map(Number)
  for (const [re, n] of MONTHS) {
    if (re.test(t)) {
      // Przelew w styczniu „za grudzień” dotyczy poprzedniego roku
      const year = n > bm ? by - 1 : by
      return { month: ym(year, n), guessed: false }
    }
  }
  return { month: prevMonth(tx.booking_date), guessed: true }
}

/**
 * Typy podatku wprost z tytułu przelewu, w kolejności wystąpienia („VAT-7” → VAT, „PIT-4R” → PIT4…).
 * Pusta lista, gdy tytuł nie mówi, jaki to podatek. Rozpoznaje też symbole sklejone z nazwą
 * urzędu („…ROZLICZENIOWEVAT-7 US-TRANSFER”), ale tylko z numerem formularza.
 */
export function titleTaxTypes(
  title: string | null | undefined,
): Exclude<ObligationTaxType, 'ZUS' | 'ZUS_SPOLKA' | 'PPK' | 'OTHER'>[] {
  const t = `${title ?? ''}`.toUpperCase()
  type T = ReturnType<typeof titleTaxTypes>[number]
  const hits: { type: T; at: number }[] = []
  const find = (re: RegExp, type: T) => {
    const i = t.search(re)
    if (i >= 0) hits.push({ type, at: i })
  }
  find(/\bVAT[- ]?(7K?|8|9M|ZD)?\b|\bJPK\b/, 'VAT')
  find(/\bCIT[- ]?(8|ST|TP)?\b/, 'CIT')
  find(/\bPIT[- ]?4R?\b|\bPIT[- ]?8AR\b/, 'PIT4')
  find(/\bPIT[- ]?(5L?|36L?|28|PPE)\b|\bPPE\b|\bPIT\b(?![- ]?4|[- ]?8)/, 'PIT')
  hits.sort((a, b) => a.at - b.at)
  const out: T[] = []
  for (const h of hits) if (!out.includes(h.type)) out.push(h.type)
  return out
}

/** Typy zobowiązań, których może dotyczyć przelew, od najbardziej prawdopodobnego. */
export function taxTypesFor(tx: Pick<TaxTxLike, 'amount' | 'title' | 'counterparty_name'>): ObligationTaxType[] {
  const kind = taxTxKind(tx)
  if (!kind) return []
  if (kind === 'ZUS') return ['ZUS', 'ZUS_SPOLKA', 'PPK']
  const out: ObligationTaxType[] = titleTaxTypes(tx.title)
  // PIT-4R płacą też osoby, którym księgowa wpisała po prostu „PIT”
  if (out.includes('PIT4') && !out.includes('PIT')) out.push('PIT')
  if (out.length === 0) out.push('VAT', 'PIT', 'CIT', 'PIT4', 'OTHER')
  else out.push('OTHER')
  return out
}

/**
 * Wybiera zobowiązanie dla przelewu. Kolejność:
 *  1. dokładnie pozostała kwota (dowolny pasujący typ),
 *  2. pierwszy typ z tytułu, który ma jeszcze coś do zapłaty,
 *  3. pierwszy typ z tytułu (nadpłata).
 * Bierze pod uwagę tylko zobowiązania wysłane klientowi, z tego samego okresu.
 */
export function pickObligation(tx: TaxTxLike, obligations: ObligationLike[]): ObligationLike | null {
  const types = taxTypesFor(tx)
  if (!types.length) return null
  const { month } = taxPeriod(tx)
  const pool = obligations.filter(
    o => o.sent_at && o.month === month && types.includes(o.tax_type as ObligationTaxType),
  )
  if (!pool.length) return null
  const rank = (o: ObligationLike) => types.indexOf(o.tax_type as ObligationTaxType)
  pool.sort((a, b) => rank(a) - rank(b))
  const amount = round2(Math.abs(tx.amount))
  const left = (o: ObligationLike) => round2(Number(o.amount) - Number(o.paid_amount || 0))
  return pool.find(o => Math.abs(left(o) - amount) < 0.01) ?? pool.find(o => left(o) > 0.005) ?? pool[0]
}

/**
 * Czy wydatek to tylko przeniesienie pieniędzy na inny rachunek firmy, a nie zapłata do urzędu.
 * Przykład z PKO: podatek płacony z rachunku VAT widać jako „-X” na rachunku VAT (tytuł z mikrorachunkiem),
 * „+X” na rachunku głównym i dopiero „-X” do urzędu z rachunku głównego. Liczymy tylko ostatni wiersz,
 * więc wydatek z lustrzanym wpływem tej samej kwoty na innym rachunku firmy (do 3 dni) pomijamy.
 */
export function isFundingTransfer(
  tx: { amount: number; booking_date: string; bank_account_id?: string | null },
  credits: { amount: number; booking_date: string; bank_account_id?: string | null }[],
): boolean {
  if (!(tx.amount < 0)) return false
  const amount = round2(Math.abs(tx.amount))
  return credits.some(
    c =>
      c.amount > 0 &&
      Math.abs(round2(c.amount) - amount) < 0.005 &&
      !!tx.bank_account_id &&
      !!c.bank_account_id &&
      c.bank_account_id !== tx.bank_account_id &&
      Math.abs(Date.parse(c.booking_date) - Date.parse(tx.booking_date)) <= 3 * 86400000,
  )
}

/** Stan zapłaty zobowiązania. */
export function paymentState(amount: number, paid: number): PaymentState {
  const a = round2(Number(amount) || 0)
  const p = round2(Number(paid) || 0)
  if (a <= 0.005 && p <= 0.005) return 'paid' // nic do zapłaty
  if (p <= 0.005) return 'unpaid'
  if (p < a - 0.005) return 'partial'
  if (p > a + 0.005) return 'overpaid'
  return 'paid'
}

export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  unpaid: 'Nieopłacone',
  partial: 'Zapłacone częściowo',
  paid: 'Zapłacone w całości',
  overpaid: 'Nadpłata',
}

/** Status w tax_obligations po zmianie zapłaconej kwoty. */
export function obligationStatus(amount: number, paid: number, dueDate: string | null, today = todayInCountry()) {
  const s = paymentState(amount, paid)
  if (s === 'paid' || s === 'overpaid') return 'paid'
  if (dueDate && dueDate < today) return 'overdue'
  return s === 'partial' ? 'partially_paid' : 'pending'
}

export const MISSING_INFO_TEXT = 'Brak informacji od księgowej o zobowiązaniu podatkowym'
