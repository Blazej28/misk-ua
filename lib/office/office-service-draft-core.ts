import type { ServiceItem } from '@/lib/invoicing/recurring'

/**
 * Faktura biura dla klienta („Fakturowanie biura” → „Wystaw fakturę”): pozycje za wybrany miesiąc
 * z cennika klienta (stałe pozycje okna faktury cyklicznej), a bez cennika z opłaty miesięcznej
 * z „Czas pracy i rentowność” albo z liczby dokumentów (cena do wpisania), plus godziny dodatkowej pracy i spotkań.
 * Czyste funkcje (testy: tests/office-service-draft.test.ts).
 */

export interface DraftItem {
  name: string
  quantity: string
  unit: string
  /** Pusty = cena do wpisania przez księgową */
  unit_price: string
  vat_rate: string
  origin: 'price_list' | 'fee' | 'documents' | 'extra_time' | 'meetings'
}

export interface DraftMeasured {
  documents: number
  /** godziny (do kwadransa w górę) */
  extra_time: number
  meetings: number
}

export interface DraftInput {
  items: ServiceItem[] | null
  monthlyFee: number | null
  measured: DraftMeasured
  /** Okres w nazwie pozycji */
  period: string
  defaultVat: string
}

const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень']

/** "2026-11" → okres w nazwie pozycji w języku wersji */
export function periodLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

/** Minuty → godziny z dokładnością do kwadransa w górę (jak zwykle liczą biura). */
export function hours(minutes: number): number {
  if (!(minutes > 0)) return 0
  return Math.ceil(minutes / 15) / 4
}

const num = (n: number) => String(Math.round(n * 10000) / 10000)
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const fill = (name: string, period: string) => name.replace(/\{okres\}/gi, period)

export function buildServiceDraft({ items, monthlyFee, measured, period, defaultVat }: DraftInput): DraftItem[] {
  const out: DraftItem[] = []
  if (items?.length) {
    for (const i of items) out.push({ name: fill(i.name, period), quantity: num(i.quantity), unit: i.unit, unit_price: money(i.unit_price), vat_rate: i.vat_rate, origin: 'price_list' })
  } else if (monthlyFee != null && monthlyFee > 0) {
    out.push({ name: `Бухгалтерські послуги за ${period}`, quantity: '1', unit: 'посл.', unit_price: money(monthlyFee), vat_rate: defaultVat, origin: 'fee' })
  } else {
    const docs = measured.documents
    out.push({ name: `Бухгалтерські послуги за ${period}`, quantity: num(Math.max(1, docs)), unit: docs > 0 ? 'шт.' : 'посл.', unit_price: '', vat_rate: defaultVat, origin: 'documents' })
  }
  const vat = out[0]?.vat_rate ?? defaultVat
  if (measured.extra_time > 0) out.push({ name: `Додаткова робота бюро – ${period}`, quantity: num(measured.extra_time), unit: 'год.', unit_price: '', vat_rate: vat, origin: 'extra_time' })
  if (measured.meetings > 0) out.push({ name: `Зустрічі з клієнтом – ${period}`, quantity: num(measured.meetings), unit: 'год.', unit_price: '', vat_rate: vat, origin: 'meetings' })
  return out
}

/** Suma netto pozycji z ceną (podgląd na ekranie). */
export function draftNet(items: DraftItem[]): number {
  return Math.round(items.reduce((a, i) => a + (i.unit_price === '' ? 0 : Number(i.quantity) * Number(i.unit_price)), 0) * 100) / 100
}
