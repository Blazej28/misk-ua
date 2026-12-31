import { round2 } from '@/lib/utils'

/**
 * Karnety i pakiety usług – część czysta (bez bazy).
 * Rodzaj = szablon (liczba wejść, ważność, cena). Karnet = rodzaj sprzedany klientowi, z listą wykorzystanych wejść.
 */

export interface PassType {
  id: string
  name: string
  /** Liczba wejść albo zabiegów; null = bez limitu */
  entries: number | null
  /** Ważność w dniach od pierwszego dnia; null = bezterminowo */
  valid_days: number | null
  price: number
  vat_rate: string
  active: boolean
  notes: string | null
}

export interface PassUse {
  id: string
  on: string
  qty: number
  note: string | null
}

export interface Pass {
  id: string
  company_id: string
  number: string
  type_id: string | null
  name: string
  entries: number | null
  valid_from: string
  valid_to: string | null
  /** Cena brutto z dnia sprzedaży */
  price: number
  vat_rate: string
  paid_on: string | null
  cancelled: boolean
  uses: PassUse[]
  notes: string | null
  customer_name: string
  customer_phone: string | null
  customer_email: string | null
  customer_nip: string | null
  customer_address: string | null
  customer_postal_code: string | null
  customer_city: string | null
  invoice_id: string | null
  updated_at: string
}

export type PassStatus = 'active' | 'future' | 'used' | 'expired' | 'cancelled'
export const STATUS_LABEL: Record<PassStatus, string> = {
  active: 'Aktywny',
  future: 'Od późniejszego dnia',
  used: 'Wykorzystany',
  expired: 'Po terminie',
  cancelled: 'Anulowany',
}

export const passNumber = (seq: number, year: number) => `KN/${seq}/${year}`

const DAY = 86_400_000
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10)

/** Ostatni dzień ważności: 30 dni od 1 grudnia to 30 grudnia (pierwszy dzień się liczy). */
export const validTo = (from: string, days: number | null) => (days ? addDays(from, days - 1) : null)

export const usedEntries = (p: Pick<Pass, 'uses'>) => p.uses.reduce((s, u) => s + u.qty, 0)
/** Ile wejść zostało; null = bez limitu. */
export const entriesLeft = (p: Pick<Pass, 'uses' | 'entries'>) =>
  p.entries === null ? null : Math.max(0, p.entries - usedEntries(p))

type Dated = Pick<Pass, 'uses' | 'entries' | 'valid_from' | 'valid_to' | 'cancelled'>

export function passStatus(p: Dated, today: string): PassStatus {
  if (p.cancelled) return 'cancelled'
  if (entriesLeft(p) === 0) return 'used'
  if (p.valid_to && p.valid_to < today) return 'expired'
  return p.valid_from > today ? 'future' : 'active'
}

/** Czy można zapisać wejście w tym dniu. Zwraca komunikat dla użytkownika albo null. */
export function entryProblem(p: Dated, on: string, qty: number): string | null {
  const pl = (d: string) => d.split('-').reverse().join('.')
  if (p.cancelled) return 'Karnet jest anulowany.'
  if (on < p.valid_from) return `Karnet jest ważny dopiero od ${pl(p.valid_from)}.`
  if (p.valid_to && on > p.valid_to) return `Karnet był ważny do ${pl(p.valid_to)}. Możesz przedłużyć jego ważność.`
  const left = entriesLeft(p)
  if (left === 0) return 'Wszystkie wejścia z karnetu są wykorzystane.'
  return left !== null && qty > left ? `Na karnecie zostało tylko: ${left}.` : null
}

/** Dni do końca ważności, gdy karnet jest aktywny i ma koniec; inaczej null. */
export function daysLeft(p: Dated, today: string): number | null {
  if (!p.valid_to || passStatus(p, today) !== 'active') return null
  return Math.round((Date.parse(p.valid_to) - Date.parse(today)) / DAY)
}

/** Podsumowanie: aktywne, sprzedaż od pierwszego dnia miesiąca, niezapłacone. */
export function summary(list: (Dated & Pick<Pass, 'price' | 'paid_on'> & { sold_on: string })[], today: string) {
  const month = today.slice(0, 7)
  const valid = list.filter(p => !p.cancelled)
  const sold = valid.filter(p => p.sold_on.slice(0, 7) === month)
  const sum = (x: { price: number }[]) => round2(x.reduce((s, p) => s + p.price, 0))
  return {
    active: list.filter(p => passStatus(p, today) === 'active').length,
    sold: sold.length,
    soldValue: sum(sold),
    unpaid: sum(valid.filter(p => !p.paid_on)),
  }
}
