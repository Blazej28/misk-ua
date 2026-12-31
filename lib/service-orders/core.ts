import { DEFAULT_VAT_RATE } from '@/lib/country'
import { getVatRate } from '@/lib/invoicing/vat'
import { mulDivRound, mulRound, round2 } from '@/lib/utils'

/**
 * Zlecenia serwisowe (warsztat, serwis sprzętu) – część czysta (bez bazy).
 * Zlecenie = jedno auto albo sprzęt przyjęty do naprawy: usterka, diagnoza, części i robocizna, status dla klienta.
 */

export const MODULE_KEY = 'service_orders' as const

export const STATUSES = [
  'received',
  'diagnosis',
  'waiting_approval',
  'waiting_parts',
  'in_progress',
  'ready',
  'released',
  'cancelled',
] as const
export type OrderStatus = (typeof STATUSES)[number]

export const STATUS_LABEL: Record<OrderStatus, string> = {
  received: 'Przyjęte',
  diagnosis: 'Diagnoza',
  waiting_approval: 'Czeka na zgodę klienta',
  waiting_parts: 'Czeka na części',
  in_progress: 'W naprawie',
  ready: 'Do odbioru',
  released: 'Wydane',
  cancelled: 'Anulowane',
}
/** Status widziany przez klienta na stronie z linku. */
export const CLIENT_STATUS_LABEL: Record<OrderStatus, string> = {
  ...STATUS_LABEL,
  received: 'Przyjęte do naprawy',
  diagnosis: 'Sprawdzamy usterkę',
  waiting_approval: 'Czekamy na Twoją zgodę',
  waiting_parts: 'Czekamy na części',
  ready: 'Gotowe do odbioru',
}
export const isStatus = (v: unknown): v is OrderStatus =>
  typeof v === 'string' && (STATUSES as readonly string[]).includes(v)
export const isClosed = (s: OrderStatus) => s === 'released' || s === 'cancelled'

export type ItemKind = 'vehicle' | 'device'
export type LineKind = 'part' | 'labor'
export type PriceMode = 'net' | 'gross'

/** Stawki do wyboru na zleceniu (krajowa sprzedaż); inne ustawia się już na fakturze. */
export const LINE_VAT_RATES = ['20', '14', '7', '0', 'bez', 'zw'] as const
/** Stawka podpowiadana na nowych pozycjach: firma, która nie płaci ПДВ, dostaje „без ПДВ”. */
export const firmVat = (vatPayer: boolean | null | undefined, rate = DEFAULT_VAT_RATE) =>
  vatPayer === false ? 'bez' : rate
export const isLineVat = (v: unknown): v is string => (LINE_VAT_RATES as readonly unknown[]).includes(v)

/** Napis stawki na ekranie: „20%”, „без ПДВ”, „звільнено”. */
export const lineVatLabel = (v: string) => (v === 'bez' ? 'без ПДВ' : v === 'zw' ? 'звільнено' : `${v}%`)

export const orderNumber = (seq: number, year: number) => `ZS/${seq}/${year}`

export interface PricedLine {
  kind: LineKind
  qty: number
  unit_price: number
  vat_rate: string
}

/** Suma zlecenia jak na fakturze (te same działania co calcInvoice, co do grosza): netto i VAT liczone od sum w danej stawce, według trybu cen zlecenia. */
export function orderTotals(lines: PricedLine[], mode: PriceMode) {
  const byRate = new Map<string, number>()
  let parts = 0
  let labor = 0
  for (const l of lines) {
    const v = mulRound(2, l.qty, l.unit_price)
    byRate.set(l.vat_rate, round2((byRate.get(l.vat_rate) ?? 0) + v))
    if (l.kind === 'part') parts = round2(parts + v)
    else labor = round2(labor + v)
  }
  let net = 0
  let gross = 0
  for (const [rate, sum] of byRate) {
    const p = getVatRate(rate).percent
    const vat = mulDivRound(2, sum, p, mode === 'net' ? 100 : 100 + p)
    net = round2(net + (mode === 'net' ? sum : sum - vat))
    gross = round2(gross + (mode === 'net' ? sum + vat : sum))
  }
  return { parts, labor, net, vat: round2(gross - net), gross }
}

/** Kwota, na którą zgadza się klient: wpisana wycena, a bez niej suma części i robocizny (zawsze brutto). */
export function approvalAmount(o: { estimate: number | null; price_mode: PriceMode }, lines: PricedLine[]): number {
  return o.estimate ?? orderTotals(lines, o.price_mode).gross
}

/** Zgoda klienta dotyczy konkretnej kwoty: po zmianie kosztu trzeba zapytać ponownie. */
export function approvalState(
  o: { approval: 'accepted' | 'rejected' | null; approval_amount: number | null },
  amount: number,
): 'none' | 'accepted' | 'rejected' | 'outdated' {
  if (!o.approval) return 'none'
  if (o.approval === 'accepted' && amount > Number(o.approval_amount ?? 0) + 0.005) return 'outdated'
  return o.approval
}

/** Link dla klienta działa do 90 dni po wydaniu albo anulowaniu zlecenia. */
export const PUBLIC_DAYS_AFTER_CLOSE = 90
export function publicLinkExpired(closedOn: string | null, today: string): boolean {
  return !!closedOn && (Date.parse(today) - Date.parse(closedOn)) / 86_400_000 > PUBLIC_DAYS_AFTER_CLOSE
}
