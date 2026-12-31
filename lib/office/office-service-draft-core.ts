import { DEFAULT_VAT_RATE } from '@/lib/country'
import { isVariable, lineQuantity, type Measured, type ServiceSource } from '@/lib/invoicing/service-sources'
import type { ServiceItem } from '@/lib/invoicing/recurring'

/**
 * Faktura biura dla klienta („Fakturowanie biura” → „Wystaw fakturę”): pozycje wyliczone za wybrany miesiąc
 * z cennika klienta (okno „Cennik i faktura cykliczna”: stała kwota, stawka za dokument, godziny),
 * a bez cennika z opłaty miesięcznej z „Czas pracy i rentowność” albo z liczby dokumentów (cena do wpisania).
 * Czyste funkcje (testy: tests/office-service-draft.test.ts).
 */

export interface DraftItem {
  name: string
  quantity: string
  unit: string
  /** Pusty = cena do wpisania przez księgową */
  unit_price: string
  vat_rate: string
  /** Skąd pozycja (podpowiedź na ekranie) */
  origin: 'price_list' | 'fee' | 'documents' | 'extra_time' | 'meetings' | 'program_time'
}

export interface DraftInput {
  /** Pozycje cennika klienta (harmonogram faktury cyklicznej biura), null = brak cennika */
  items: ServiceItem[] | null
  /** Opłata miesięczna klienta z „Czas pracy i rentowność” */
  monthlyFee: number | null
  measured: Measured
  /** Okres w nazwie pozycji, np. „listopad 2026” */
  period: string
  defaultVat: string
}
const MONTHS = [
  'січень',
  'лютий',
  'березень',
  'квітень',
  'травень',
  'червень',
  'липень',
  'серпень',
  'вересень',
  'жовтень',
  'листопад',
  'грудень',
]

/** "2026-11" → okres w nazwie pozycji w języku wersji */
export function periodLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return `${MONTHS[m - 1]} ${y}`
}

const num = (n: number) => String(Math.round(n * 10000) / 10000)
const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2)
const fill = (name: string, period: string) => name.replace(/\{okres\}/gi, period)

export function buildServiceDraft({
  items,
  monthlyFee,
  measured,
  period,
  defaultVat = DEFAULT_VAT_RATE,
}: DraftInput): DraftItem[] {
  const out: DraftItem[] = []
  const covered = new Set<ServiceSource>()
  if (items?.length) {
    for (const i of items) {
      const q = lineQuantity(i, measured)
      if (isVariable(i.source)) covered.add(i.source as ServiceSource)
      if (q <= 0) continue
      out.push({
        name: fill(i.name, period),
        quantity: num(q),
        unit: i.unit,
        unit_price: money(i.unit_price),
        vat_rate: i.vat_rate,
        origin: 'price_list',
      })
    }
  } else if (monthlyFee != null && monthlyFee > 0) {
    out.push({
      name: `Бухгалтерські послуги за ${period}`,
      quantity: '1',
      unit: 'посл.',
      unit_price: money(monthlyFee),
      vat_rate: defaultVat,
      origin: 'fee',
    })
  } else {
    const docs = Number(measured.documents ?? 0)
    out.push({
      name: `Бухгалтерські послуги за ${period}`,
      quantity: num(Math.max(1, docs)),
      unit: docs > 0 ? 'шт.' : 'посл.',
      unit_price: '',
      vat_rate: defaultVat,
      origin: 'documents',
    })
  }
  const vat = out[0]?.vat_rate ?? defaultVat
  const extra = Number(measured.extra_time ?? 0)
  if (extra > 0 && !covered.has('extra_time'))
    out.push({
      name: `Додаткова робота бюро – ${period}`,
      quantity: num(extra),
      unit: 'год.',
      unit_price: '',
      vat_rate: vat,
      origin: 'extra_time',
    })
  const meet = Number(measured.meetings ?? 0)
  if (meet > 0 && !covered.has('meetings'))
    out.push({
      name: `Зустрічі з клієнтом – ${period}`,
      quantity: num(meet),
      unit: 'год.',
      unit_price: '',
      vat_rate: vat,
      origin: 'meetings',
    })
  const program = Number(measured.program_time ?? 0)
  if (program > 0 && !covered.has('program_time'))
    out.push({
      name: `Praca biura w programie – ${period}`,
      quantity: num(program),
      unit: 'godz.',
      unit_price: '',
      vat_rate: vat,
      origin: 'program_time',
    })
  return out
}

/** Suma netto pozycji z ceną (podgląd na ekranie). */
export function draftNet(items: DraftItem[]): number {
  return (
    Math.round(
      items.reduce((a, i) => a + (i.unit_price === '' ? 0 : Number(i.quantity) * Number(i.unit_price)), 0) * 100,
    ) / 100
  )
}
