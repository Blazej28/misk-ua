import { calcInvoice, type CalcFrom } from '@/lib/invoicing/calc'
import {
  includedFor,
  isVariable,
  lineQuantity,
  SOURCE_BY_KEY,
  type Measured,
  type ServiceSource,
} from '@/lib/invoicing/service-sources'
import { round2 } from '@/lib/utils'

/**
 * Specyfikacja faktury biura (Fakturowanie biura → „Specyfikacja”): od wersji cennika klienta, przez zmierzone ilości,
 * do kwot na fakturze, z dowodem przy każdej pozycji. Ten sam opis zapisujemy przy każdej fakturze z cennika
 * (office_invoice_specs), więc po zmianie cennika starą kalkulację da się odtworzyć co do grosza.
 * Czyste funkcje, bez bazy. Testy: tests/specyfikacja-faktury-biura.test.ts
 */

export type PriceMode = CalcFrom

export const PRICE_MODE_LABEL: Record<PriceMode, string> = { net: 'NETTO', gross: 'BRUTTO' }

export interface SpecItem {
  name: string
  quantity: number
  unit: string
  unit_price: number
  vat_rate: string
  source?: ServiceSource | null
  included?: number | null
}

/** package – stała opłata, overage – ilość ponad limit pakietu, time / meeting – godziny, one_off – pozycja jednorazowa. */
export type SpecLineKind = 'package' | 'overage' | 'time' | 'meeting' | 'one_off' | 'adjustment'

export interface SpecLine {
  kind: SpecLineKind
  source: ServiceSource
  name: string
  unit: string
  /** Ilość na fakturze (przy pozycjach z licznika: nadwyżka ponad limit). */
  quantity: number
  unit_price: number
  vat_rate: string
  /** Zmierzone w okresie i wliczone w pakiet; tylko pozycje z licznika. */
  measured?: number
  included?: number
  net: number
  vat: number
  gross: number
}

/** Wpis czasu, z którego policzono godziny. Osobę i notatkę doczytuje ekran – kopii danych pracownika tu nie ma. */
export interface TimeEvidence {
  id: string
  date: string
  minutes: number
  kind: 'extra' | 'meeting'
}

export interface SpecEvidence {
  /** Liczniki dokumentów osobno dla każdego miesiąca: miesiąc → licznik → liczba. */
  counters?: Record<string, Record<string, number>>
  time?: TimeEvidence[]
  /** Czas z licznika zatwierdzony do faktury: miesiąc, minuty zatwierdzone i stan licznika w chwili zatwierdzenia. */
  /** Minuty, których nie da się przypisać do tego biura (klient dwóch biur); nie ma ich na fakturze. */
  unassigned_minutes?: number
  approvals?: { month: string; minutes: number; tracked_minutes: number; approved_at: string }[]
}

export interface SpecPrice {
  /** null – cennik sprzed numerowania wersji. */
  version: number | null
  since: string | null
  mode: PriceMode
  items: SpecItem[]
}

export interface SpecInput {
  service: string
  run_date: string
  sale_date: string
  /** Tekst wstawiany za „{okres}”, np. „listopad 2026”. */
  period: string
  months: string[]
  price: SpecPrice
  measured: Measured
  extras: SpecItem[]
  /** Pozycje spoza cennika doliczone przez program (np. rabat z polecenia). */
  adjustments?: SpecItem[]
  evidence?: SpecEvidence
}

export interface SpecTotals {
  net: number
  vat: number
  gross: number
  rates: { rate: string; net: number; vat: number; gross: number }[]
}

export interface BillingSpec extends SpecInput {
  schema: 1
  lines: SpecLine[]
  totals: SpecTotals
}

const KIND: Partial<Record<ServiceSource, SpecLineKind>> = {
  fixed: 'package',
  extra_time: 'time',
  program_time: 'time',
  meetings: 'meeting',
}
const fill = (name: string, period: string) => name.replace(/\{okres\}/gi, period)

/**
 * Wszystkie pozycje cennika: także te, które w tym okresie wychodzą na zero (nadwyżki nie było) – na ekranie widać,
 * dlaczego nie ma ich na fakturze.
 */
export function buildBillingSpec(input: SpecInput): BillingSpec {
  const { period } = input
  const n = input.months.length
  const raw: Omit<SpecLine, 'net' | 'vat' | 'gross'>[] = [
    ...input.price.items.map(i => {
      const source = i.source ?? 'fixed'
      const base = { source, name: fill(i.name, period), unit: i.unit, unit_price: i.unit_price, vat_rate: i.vat_rate }
      return isVariable(source)
        ? {
            ...base,
            kind: KIND[source] ?? ('overage' as const),
            quantity: lineQuantity(i, input.measured, n),
            measured: Number(input.measured[source] ?? 0),
            included: includedFor(i, n),
          }
        : { ...base, kind: 'package' as const, quantity: i.quantity }
    }),
    ...input.extras.map(i => ({ ...plain(i, period), kind: 'one_off' as const })),
    ...(input.adjustments ?? []).map(i => ({ ...plain(i, period), kind: 'adjustment' as const })),
  ]
  // Ten sam rachunek co na fakturze: VAT od sumy w stawce, tylko pozycje z niezerową ilością
  const billed = raw.filter(l => l.quantity > 0)
  const calc = calcInvoice(billed, input.price.mode)
  const amounts = new Map(billed.map((l, i) => [l, calc.items[i]]))
  return {
    ...input,
    schema: 1,
    lines: raw.map(l => ({ ...l, ...(amounts.get(l) ?? { net: 0, vat: 0, gross: 0 }) })),
    totals: {
      net: calc.net_total,
      vat: calc.vat_total,
      gross: calc.gross_total,
      rates: calc.breakdown.map(({ rate, net, vat, gross }) => ({ rate, net, vat, gross })),
    },
  }
}

const plain = (i: SpecItem, period: string) => ({
  source: 'fixed' as const,
  name: fill(i.name, period),
  unit: i.unit,
  quantity: i.quantity,
  unit_price: i.unit_price,
  vat_rate: i.vat_rate,
})

/** Pozycje, które trafiają na fakturę. */
export const billedLines = (spec: Pick<BillingSpec, 'lines'>) => spec.lines.filter(l => l.quantity > 0)

/**
 * Liczy zapisaną specyfikację od nowa z jej własnego cennika i ilości. Zwraca różnice; pusta lista = kwoty się zgadzają.
 */
export function replayDifferences(spec: BillingSpec): string[] {
  const again = buildBillingSpec(spec)
  const out: string[] = []
  for (const k of ['net', 'vat', 'gross'] as const)
    if (again.totals[k] !== spec.totals[k]) out.push(`${k}: ${spec.totals[k]} ≠ ${again.totals[k]}`)
  spec.lines.forEach((l, i) => {
    const a = again.lines[i]
    if (!a || a.quantity !== l.quantity || a.net !== l.net || a.gross !== l.gross) out.push(l.name)
  })
  return out
}

/** To, od czego zależą kwoty i treść faktury (bez dowodów). Zmiana po obejrzeniu podglądu wymaga ponownego sprawdzenia. */
export const specFingerprint = (s: BillingSpec): string =>
  JSON.stringify([
    s.run_date,
    s.sale_date,
    s.months,
    s.price.mode,
    s.lines.map(l => [
      l.kind,
      l.name,
      l.unit,
      l.quantity,
      l.unit_price,
      l.vat_rate,
      l.measured ?? null,
      l.included ?? null,
    ]),
    s.totals.net,
    s.totals.vat,
    s.totals.gross,
  ])

export interface NotBilled {
  source: 'extra_time' | 'meetings' | 'program_time'
  label: string
  hours: number
}

/**
 * Godziny, których cennik nie przewiduje. Same nie trafiają na fakturę: bez ustalonej stawki nie ma dowodu,
 * że klient zgodził się płacić za czas.
 */
export function notBilledTime(spec: Pick<BillingSpec, 'price' | 'measured'>): NotBilled[] {
  const priced = new Set(spec.price.items.map(i => i.source))
  return (['extra_time', 'meetings', 'program_time'] as const)
    .filter(s => !priced.has(s) && Number(spec.measured[s] ?? 0) > 0)
    .map(s => ({ source: s, label: SOURCE_BY_KEY.get(s)!.label, hours: round2(Number(spec.measured[s])) }))
}
