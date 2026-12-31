import { DEFAULT_VAT_RATE } from '@/lib/country'
import { orderTotals, type PriceMode } from '@/lib/service-orders/core'
import { round2 } from '@/lib/utils'

/**
 * Najem lokali i rozliczanie mediów – część czysta (bez bazy).
 * Lokal → umowa z najemcą (czynsz i stałe opłaty) → miesiąc: czynsz, opłaty i media z odczytu licznika albo faktury.
 */

export const LINE_KINDS = ['rent', 'fee', 'power', 'gas', 'heating', 'water', 'waste', 'internet', 'other'] as const
export type LineKind = (typeof LINE_KINDS)[number]
export const LINE_KIND_LABEL: Record<LineKind, string> = {
  rent: 'Czynsz najmu',
  fee: 'Stała opłata',
  power: 'Prąd',
  gas: 'Gaz',
  heating: 'Ogrzewanie',
  water: 'Woda i ścieki',
  waste: 'Śmieci',
  internet: 'Internet',
  other: 'Inne media',
}
export const isLineKind = (v: unknown): v is LineKind => (LINE_KINDS as readonly unknown[]).includes(v)
/** Media do dodania w miesiącu: podpowiedziana jednostka i stawka VAT (można zmienić). */
export const MEDIA: { kind: LineKind; unit: string; vat_rate: string }[] = [
  { kind: 'power', unit: 'kWh', vat_rate: DEFAULT_VAT_RATE },
  { kind: 'gas', unit: 'kWh', vat_rate: DEFAULT_VAT_RATE },
  { kind: 'heating', unit: 'GJ', vat_rate: DEFAULT_VAT_RATE },
  { kind: 'water', unit: 'm3', vat_rate: DEFAULT_VAT_RATE },
  { kind: 'waste', unit: 'usł.', vat_rate: DEFAULT_VAT_RATE },
  { kind: 'internet', unit: 'usł.', vat_rate: DEFAULT_VAT_RATE },
  { kind: 'other', unit: 'usł.', vat_rate: DEFAULT_VAT_RATE },
]

/**
 * Stawka VAT podpowiadana przy mediach. Opłata za śmieci to element najmu, więc ma stawkę czynszu
 * (interpretacja KIS 0113-KDIPT1-2.4012.961.2025.2.PRP z 15.01.2026, wyrok NSA I FSK 1098/18).
 */
export const mediaVat = (kind: LineKind, lines: { kind: LineKind; vat_rate: string }[]) =>
  (kind === 'waste' ? lines.find(l => l.kind === 'rent')?.vat_rate : undefined) ??
  MEDIA.find(m => m.kind === kind)?.vat_rate ??
  DEFAULT_VAT_RATE

export interface MonthLine {
  kind: LineKind
  name: string
  unit: string
  /** Ilość; przy odczycie licznika liczona z różnicy. null = czeka na odczyt */
  qty: number | null
  price: number
  vat_rate: string
  meter_from: number | null
  meter_to: number | null
}

export interface Premises {
  id: string
  name: string
  address: string | null
  area: number | null
  notes: string | null
  active: boolean
}

export interface FixedFee {
  name: string
  price: number
  vat_rate: string
}

export interface Tenancy {
  id: string
  premises_id: string
  tenant_name: string
  tenant_phone: string | null
  tenant_email: string | null
  tenant_nip: string | null
  tenant_address: string | null
  tenant_postal_code: string | null
  tenant_city: string | null
  date_from: string
  date_to: string | null
  rent: number
  price_mode: PriceMode
  vat_rate: string
  fees: FixedFee[]
  due_day: number
  deposit: number | null
  deposit_received_on: string | null
  deposit_returned: number | null
  deposit_returned_on: string | null
  notes: string | null
}

export interface RentMonth {
  id: string
  tenancy_id: string
  month: string
  lines: MonthLine[]
  price_mode: PriceMode
  paid_on: string | null
  invoice_id: string | null
}

export interface MonthInvoice {
  id: string
  number: string | null
  status: string
  payment_status: string
  due_date: string | null
}

const pad = (n: number) => String(n).padStart(2, '0')
export const monthDays = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}
export const monthStart = (month: string) => `${month}-01`
export const monthEnd = (month: string) => `${month}-${pad(monthDays(month))}`
export const prevMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
}
export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v)
/** Miesiąc do nazwy pozycji i wydruku: 12.2026. */
export const monthShort = (month: string) => month.split('-').reverse().join('.')

type Period = Pick<Tenancy, 'date_from' | 'date_to'>

/** Czy umowa trwa choć jeden dzień w tym miesiącu. */
export const activeIn = (t: Period, month: string) =>
  t.date_from <= monthEnd(month) && (!t.date_to || t.date_to >= monthStart(month))

/** Dni najmu w miesiącu (pierwszy i ostatni miesiąc bywa niepełny). */
export function rentedDays(t: Period, month: string): number {
  if (!activeIn(t, month)) return 0
  const from = t.date_from > monthStart(month) ? Number(t.date_from.slice(8)) : 1
  const to = t.date_to && t.date_to < monthEnd(month) ? Number(t.date_to.slice(8)) : monthDays(month)
  return to - from + 1
}

/** Termin płatności czynszu w miesiącu (31. dzień w krótszym miesiącu = ostatni). */
export const rentDue = (dueDay: number, month: string) => `${month}-${pad(Math.min(dueDay, monthDays(month)))}`

const isMedia = (k: LineKind) => k !== 'rent' && k !== 'fee'

/**
 * Pozycje na nowy miesiąc: czynsz (za niepełny miesiąc proporcjonalnie do dni), stałe opłaty i te same media
 * co ostatnio; stan licznika „od” to poprzedni stan „do”.
 */
export function defaultLines(
  t: Pick<Tenancy, 'date_from' | 'date_to' | 'rent' | 'vat_rate' | 'fees'>,
  month: string,
  previous: MonthLine[] = [],
): MonthLine[] {
  const share = rentedDays(t, month) / monthDays(month)
  const fixed = (kind: LineKind, name: string, price: number, vat_rate: string): MonthLine => ({
    kind,
    name,
    unit: 'mies.',
    qty: 1,
    price: round2(price * share),
    vat_rate,
    meter_from: null,
    meter_to: null,
  })
  return [
    fixed('rent', LINE_KIND_LABEL.rent, t.rent, t.vat_rate),
    ...t.fees.map(f => fixed('fee', f.name, f.price, f.vat_rate)),
    ...previous
      .filter(l => isMedia(l.kind))
      .map(l => {
        const metered = l.meter_from !== null || l.meter_to !== null
        return { ...l, qty: metered ? null : l.qty, meter_from: l.meter_to ?? l.meter_from, meter_to: null }
      }),
  ]
}

/** Zużycie z licznika; null = brak odczytu albo licznik cofnięty (np. wymieniony, wtedy ilość wpisuje się ręcznie). */
export function meterUsage(from: number | null, to: number | null): number | null {
  return from === null || to === null || to < from ? null : Math.round((to - from) * 1000) / 1000
}

export const lineValue = (l: Pick<MonthLine, 'qty' | 'price'>) => round2((l.qty ?? 0) * l.price)
export const waitsForReading = (lines: MonthLine[]) => lines.some(l => l.qty === null)

export function monthTotals(lines: MonthLine[], mode: PriceMode) {
  return orderTotals(
    lines.map(l => ({ kind: 'part' as const, qty: 1, unit_price: lineValue(l), vat_rate: l.vat_rate })),
    mode,
  )
}

export type PayState = 'paid' | 'overdue' | 'due' | 'none'
export const PAY_LABEL: Record<PayState, string> = {
  paid: 'Zapłacone',
  overdue: 'Po terminie',
  due: 'Czeka na wpłatę',
  none: 'Do rozliczenia',
}

/** Stan miesiąca: faktura ma własny termin i wpłaty; bez faktury liczy się ręczne „Zapłacone”. */
export function payState(
  m: Pick<RentMonth, 'paid_on' | 'month'> | null,
  invoice: Pick<MonthInvoice, 'payment_status' | 'due_date' | 'status'> | null,
  dueDay: number,
  month: string,
  today: string,
): PayState {
  if (m?.paid_on || invoice?.payment_status === 'paid') return 'paid'
  // Miesiąc bez zapisu mógł być sprzed korzystania z modułu, więc nie nazywamy go zaległością
  if (!m) return 'none'
  const due = invoice?.due_date ?? rentDue(dueDay, month)
  if (due < today) return 'overdue'
  return invoice?.status === 'issued' ? 'due' : 'none'
}

/** Ile dni do końca umowy (null = bezterminowa). */
export const daysToEnd = (dateTo: string | null, today: string) =>
  dateTo ? Math.round((Date.parse(dateTo) - Date.parse(today)) / 86_400_000) : null
