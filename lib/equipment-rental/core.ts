import { orderTotals, type PriceMode } from '@/lib/service-orders/core'
import { round2 } from '@/lib/utils'

/**
 * Wypożyczalnia sprzętu – część czysta (bez bazy).
 * Wypożyczenie = klient, okres, lista sprzętu ze stawką za dzień i opłaty jednorazowe, kaucja, wydanie i zwrot.
 */

export const STATUSES = ['reserved', 'out', 'returned', 'cancelled'] as const
export type RentalStatus = (typeof STATUSES)[number]
export const STATUS_LABEL: Record<RentalStatus, string> = {
  reserved: 'Rezerwacja',
  out: 'Wydane',
  returned: 'Zwrócone',
  cancelled: 'Anulowane',
}

/** Jak liczyć dni: każdy rozpoczęty dzień (z dniem zwrotu) albo doby między wydaniem i zwrotem. */
export type DayCount = 'each' | 'night'
export const DAY_COUNT_LABEL: Record<DayCount, string> = {
  each: 'Każdy dzień, z dniem zwrotu',
  night: 'Doby (dzień zwrotu gratis)',
}

export interface RentalLine {
  /** Sprzęt z listy; bez niego to opłata albo rzecz spoza listy */
  item_id: string | null
  name: string
  qty: number
  /** Stawka za dzień (per = day) albo cena jednorazowa (per = once) */
  price: number
  per: 'day' | 'once'
  vat_rate: string
}

export interface Rental {
  id: string
  company_id: string
  number: string
  status: RentalStatus
  date_from: string
  date_to: string
  issued_on: string | null
  returned_on: string | null
  day_count: DayCount
  days: number | null
  price_mode: PriceMode
  lines: RentalLine[]
  deposit: number | null
  deposit_returned: number | null
  condition_out: string | null
  condition_in: string | null
  terms: string | null
  notes: string | null
  customer_name: string | null
  customer_phone: string | null
  customer_email: string | null
  customer_nip: string | null
  customer_address: string | null
  customer_postal_code: string | null
  customer_city: string | null
  invoice_id: string | null
}

export interface Equipment {
  id: string
  name: string
  code: string | null
  qty: number
  daily_rate: number | null
  deposit: number | null
  replacement_value: number | null
  vat_rate: string
  active: boolean
  notes: string | null
}

export const rentalNumber = (seq: number, year: number) => `WY/${seq}/${year}`

const DAY = 86_400_000
const diff = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY)
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10)

type Period = Pick<Rental, 'date_from' | 'date_to' | 'issued_on' | 'returned_on' | 'day_count' | 'days'>

/** Dni do rozliczenia: wpisane ręcznie albo od wydania (planu) do zwrotu (planu). Najmniej jeden. */
export function billedDays(r: Period): number {
  if (r.days !== null) return r.days
  const d = diff(r.issued_on ?? r.date_from, r.returned_on ?? r.date_to)
  return Math.max(1, r.day_count === 'each' ? d + 1 : d)
}

/** O ile dni po terminie jest zwrot (albo sprzęt nadal u klienta). 0 = w terminie. */
export function lateDays(r: Pick<Rental, 'status' | 'date_to' | 'returned_on'>, today: string): number {
  if (r.status === 'returned' && r.returned_on) return Math.max(0, diff(r.date_to, r.returned_on))
  return r.status === 'out' ? Math.max(0, diff(r.date_to, today)) : 0
}

/** Pozycje do faktury: stawka dzienna × dni × sztuki; opłata jednorazowa × sztuki. */
export const pricedLines = (r: Period & Pick<Rental, 'lines'>) => {
  const days = billedDays(r)
  return r.lines.map(l => ({ ...l, days: l.per === 'day' ? days : 1, unit_price: l.price }))
}

export function rentalTotals(r: Period & Pick<Rental, 'lines' | 'price_mode'>) {
  return orderTotals(
    pricedLines(r).map(l => ({
      kind: 'part' as const,
      qty: round2(l.qty * l.days),
      unit_price: l.price,
      vat_rate: l.vat_rate,
    })),
    r.price_mode,
  )
}

/**
 * Dni, w których sprzęt jest zajęty: [od, do). W dniu zwrotu można go wydać kolejnej osobie.
 * Sprzęt po terminie zwrotu jest zajęty także dziś, bo nadal go nie ma.
 */
function occupied(r: Pick<Rental, 'status' | 'date_from' | 'date_to' | 'issued_on'>, today: string) {
  const from = r.issued_on ?? r.date_from
  let to = r.date_to
  if (r.status === 'out' && to < today) to = addDays(today, 1)
  return { from, to: to > from ? to : addDays(from, 1) }
}

export type Booking = Pick<Rental, 'id' | 'number' | 'status' | 'date_from' | 'date_to' | 'issued_on' | 'lines'>

/** Ile sztuk jest wolnych przez cały okres (najgorszy dzień) i które wypożyczenia zajmują resztę. */
export function freeQty(
  item: Pick<Equipment, 'id' | 'qty'>,
  bookings: Booking[],
  dateFrom: string,
  dateTo: string,
  today: string,
  except?: string,
): { free: number; numbers: string[] } {
  const want = { from: dateFrom, to: dateTo > dateFrom ? dateTo : addDays(dateFrom, 1) }
  const busy = bookings
    .filter(b => b.id !== except && (b.status === 'reserved' || b.status === 'out'))
    .map(b => ({
      number: b.number,
      ...occupied(b, today),
      qty: b.lines.filter(l => l.item_id === item.id).reduce((s, l) => s + l.qty, 0),
    }))
    .filter(b => b.qty > 0 && b.from < want.to && b.to > want.from)
  // Zajętość rośnie tylko w dniu rozpoczęcia, więc wystarczy sprawdzić początki
  const starts = [want.from, ...busy.map(b => b.from).filter(d => d > want.from)]
  const used = Math.max(0, ...starts.map(d => busy.filter(b => b.from <= d && b.to > d).reduce((s, b) => s + b.qty, 0)))
  return { free: item.qty - used, numbers: busy.map(b => b.number) }
}

/** Warunki na umowie: firma może je zmienić, kolejne wypożyczenia dostają ostatnio używane. */
export const DEFAULT_TERMS = `1. Наймодавець передає Наймачеві в користування обладнання, вказане в договорі, на зазначений строк, а Наймач сплачує плату за вказаними ставками.
2. Наймач користується обладнанням за призначенням та інструкцією і не передає його іншим особам без згоди Наймодавця.
3. Наймач відповідає за втрату обладнання та за пошкодження понад звичайний знос. Про несправність повідомляє одразу і не ремонтує обладнання самостійно.
4. За кожен розпочатий день після строку повернення сплачується денна ставка з договору.
5. Застава повертається Наймачеві після повернення обладнання. Наймодавець може утримати з неї заборгованість і вартість ремонту пошкоджень.
6. В усьому іншому застосовуються норми Цивільного кодексу України про найм (оренду).`
