import { manualRevenueDates } from '@/lib/closing/revenue-window'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { round2 } from '@/lib/utils'
import { advanceStates } from './advance-corrections'
import { settledAdvances } from './advance-lock'
import { advanceValue, fullyPaidWithoutFinal } from './advances-core'
import { fetchHomeRate } from './fx-rate'
import { cleanNip } from './validators'

/**
 * Zamówienia opłacone w całości zaliczkami, bez faktury końcowej. Przychód powstaje w dniu wydania towaru albo wykonania
 * usługi (art. 12 ust. 3a ustawy o CIT, art. 14 ust. 1c ustawy o PIT), a ten dzień wskazuje firma przy fakturze
 * zaliczkowej. Zapis: kpir_overrides.ryczalt_revenue_date z kluczem `sale:<id zaliczki>`. Zwykła zaliczka nie jest
 * przychodem, więc żadne inne wyliczenie nie czyta daty zapisanej przy fakturze ZAL.
 */

export interface PaidOrder {
  /** Ostatnia zaliczka zamówienia – jej id jest kluczem zapisu w księgach */
  id: string
  advanceIds: string[]
  /** Numery wszystkich zaliczek, np. „FZ/1 + FZ/2” */
  numbers: string
  /** Dzień wydania towaru wskazany przez firmę; null = jeszcze nie wpisany */
  date: string | null
  currency: string
  /** Przychód w walucie faktur (netto, a u zwolnionego z VAT brutto) */
  value: number
  /** Kwota, w jakiej zaliczki stoją na koncie 840; null = brak kursu którejś zaliczki */
  bookedPln: number | null
  /** Przychód w złotych po kursie z dnia roboczego przed wydaniem; null = brak daty albo kursu */
  revenuePln: number | null
  buyer: Record<string, unknown>
}

const COLS =
  'id, number, issue_date, currency, exchange_rate, gross_total, order_total, vat_breakdown, buyer_nip, buyer_tax_id, buyer_eu_code, buyer_id_type, buyer_country, buyer_name, buyer_address, buyer_postal_code, buyer_city, ksef_number, ksef_status'

/** `rates: false` pomija kurs NBP (gdy potrzebna jest sama lista i daty). */
export async function paidOrders(
  companyId: string,
  vatPayer: boolean,
  o: { rates?: boolean } = {},
): Promise<PaidOrder[]> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('sales_invoices')
      .select(COLS)
      .eq('company_id', companyId)
      .eq('kind', 'ZAL')
      .eq('status', 'issued'),
  )
  if (error) throw new Error(error.message)
  const rows = ((data ?? []) as Record<string, unknown>[]).sort(
    (a, b) =>
      String(a.issue_date).localeCompare(String(b.issue_date)) || String(a.number).localeCompare(String(b.number)),
  )
  if (!rows.length) return []
  const [states, settled, dates] = await Promise.all([
    advanceStates(rows.map(r => ({ ...r, id: String(r.id), gross_total: r.gross_total }))),
    settledAdvances(companyId),
    manualRevenueDates(companyId),
  ])
  const byId = new Map(rows.map(r => [String(r.id), r]))
  const dateOf = new Map(dates.map(d => [d.key, d.date]))
  const orders = fullyPaidWithoutFinal(
    rows.map(r => ({
      id: String(r.id),
      number: (r.number as string) ?? null,
      buyer: `${cleanNip(r.buyer_nip as string) || r.buyer_tax_id || r.buyer_name || ''}|${r.currency || 'UAH'}`,
      gross: states.get(String(r.id))!.gross,
      orderTotal: states.get(String(r.id))!.orderTotal,
    })),
    new Set(settled.keys()),
  )
  return Promise.all(
    orders.map(async list => {
      const buyer = byId.get(list[list.length - 1].id)!
      const currency = String(buyer.currency || 'UAH').toUpperCase()
      const foreign = currency !== 'UAH'
      const date = list.map(a => dateOf.get(`sale:${a.id}`)).find(Boolean) ?? null
      const values = list.map(a =>
        advanceValue({ id: a.id, gross_total: a.gross, vat_breakdown: states.get(a.id)!.breakdown }, vatPayer),
      )
      const value = round2(values.reduce((s, v) => s + v, 0))
      const advanceRates = list.map(a => Number(byId.get(a.id)!.exchange_rate) || 0)
      const rate = !foreign ? 1 : date && o.rates !== false ? await rateBefore(currency, date) : null
      return {
        id: String(buyer.id),
        advanceIds: list.map(a => a.id),
        numbers: list.map(a => a.number || 'bez numeru').join(' + '),
        date,
        currency,
        value,
        bookedPln: !foreign
          ? value
          : advanceRates.every(r => r > 0)
            ? round2(values.reduce((s, v, i) => s + round2(v * advanceRates[i]), 0))
            : null,
        revenuePln: date && rate ? round2(value * rate) : null,
        buyer,
      }
    }),
  )
}

const cache = new Map<string, number>()

/** Kurs НБУ z dnia wydania towaru; null = nie udało się pobrać (nie zgadujemy). */
async function rateBefore(currency: string, date: string): Promise<number | null> {
  const key = `${currency}:${date}`
  const known = cache.get(key)
  if (known) return known
  try {
    const { rate } = await fetchHomeRate(currency, date)
    cache.set(key, rate)
    return rate
  } catch (e) {
    console.error('[paid-orders] kurs z dnia wydania:', (e as Error).message)
    return null
  }
}

export const missingDeliveryText = (orders: PaidOrder[]) =>
  `Zaliczki na całe zamówienie bez faktury końcowej: ${orders.map(x => x.numbers).join(', ')}. Przychód powstaje w dniu wydania towaru albo wykonania usługi. Wpisz ten dzień na fakturze zaliczkowej w polu „Dzień wydania towaru lub wykonania usługi”.`

export const missingDeliveryRateText = (orders: PaidOrder[]) =>
  `Nie udało się pobrać kursu НБУ z dnia wydania towaru: ${orders.map(x => x.numbers).join(', ')}. Tego przychodu nie ma jeszcze w wyliczeniu. Odśwież stronę za chwilę.`
