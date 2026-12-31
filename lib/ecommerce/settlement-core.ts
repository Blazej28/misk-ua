/**
 * Sprzedaż internetowa – logika bez bazy (do testów):
 *  - rozpisanie zbiorczej wypłaty operatora na operacje, z których się składa,
 *  - dopasowanie zamówienia do faktury wystawionej poza MiSK,
 *  - pozycje faktury z zamówienia.
 */

import type { OpKind, ShopOrderInput } from './types'
import { round2 } from '@/lib/utils'

export interface OpLite {
  id: string
  provider: string
  kind: OpKind
  occurredAt: string
  amount: number
  /** Prowizja z tego samego wiersza (PayPal, P24) – ujemna */
  fee?: number | null
  wallet: string | null
}

export interface PayoutGroup {
  payoutId: string
  provider: string
  occurredAt: string
  /** Kwota wypłaty (dodatnia – tyle powinno wpłynąć na rachunek) */
  amount: number
  opIds: string[]
  payments: number
  refunds: number
  fees: number
  other: number
  /** Saldo operacji od poprzedniej wypłaty: przy pełnym raporcie równe wypłacie */
  balance: number
  /** Różnica wypłata – saldo (np. saldo sprzed okresu raportu, blokady) */
  difference: number
}

/** Operacje portfela (bez historii opłat, która rozlicza się fakturą Allegro). */
const walletOp = (o: OpLite) => o.wallet !== 'billing' && !/WAITING/i.test(o.wallet ?? '')

/**
 * Przypisuje każdą operację portfela do najbliższej następnej wypłaty tego samego operatora:
 * wypłata obejmuje wszystko od poprzedniej wypłaty. Operacje po ostatniej wypłacie czekają na następną.
 */
export function groupPayouts(ops: OpLite[]): { groups: PayoutGroup[]; pending: string[] } {
  const byProvider = new Map<string, OpLite[]>()
  for (const o of ops) {
    if (!walletOp(o)) continue
    const key = o.provider
    if (!byProvider.has(key)) byProvider.set(key, [])
    byProvider.get(key)!.push(o)
  }
  const groups: PayoutGroup[] = []
  const pending: string[] = []
  for (const list of byProvider.values()) {
    list.sort(
      (a, b) =>
        a.occurredAt.localeCompare(b.occurredAt) || (a.kind === 'payout' ? 1 : 0) - (b.kind === 'payout' ? 1 : 0),
    )
    let bucket: OpLite[] = []
    for (const o of list) {
      if (o.kind !== 'payout') {
        bucket.push(o)
        continue
      }
      const sum = (k: OpKind) =>
        round2(
          bucket.filter(b => b.kind === k).reduce((s, b) => s + b.amount, 0) +
            (k === 'fee' ? bucket.reduce((s, b) => s + (b.fee ?? 0), 0) : 0),
        )
      const balance = round2(bucket.reduce((s, b) => s + b.amount + (b.fee ?? 0), 0))
      const amount = round2(Math.abs(o.amount))
      groups.push({
        payoutId: o.id,
        provider: o.provider,
        occurredAt: o.occurredAt,
        amount,
        opIds: bucket.map(b => b.id),
        payments: sum('payment'),
        refunds: sum('refund'),
        fees: sum('fee'),
        other: sum('other'),
        balance,
        difference: round2(amount - balance),
      })
      bucket = []
    }
    pending.push(...bucket.map(b => b.id))
  }
  return { groups, pending }
}

// Zamówienie ↔ faktura wystawiona poza MiSK

export interface InvoiceLite {
  source: 'app' | 'ksef'
  id: string
  number: string | null
  issueDate: string | null
  buyerName: string | null
  buyerNip: string | null
  gross: number
  currency: string
  /** Numer zamówienia w uwagach / opisie faktury (jeśli jest) */
  text?: string | null
}

const norm = (s: string | null | undefined) =>
  (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
/** Dni od b do a (a później = dodatnie) */
const dayDiff = (a: string, b: string) =>
  (Date.parse(`${a.slice(0, 10)}T00:00:00Z`) - Date.parse(`${b.slice(0, 10)}T00:00:00Z`)) / 86_400_000

/**
 * Faktura do zamówienia: numer zamówienia w treści faktury, albo ta sama kwota brutto w 0–14 dniach
 * od zamówienia + ten sam NIP lub nazwisko kupującego. Zwraca fakturę tylko, gdy jest jedna pewna.
 */
export function pickInvoiceForOrder(
  order: Pick<
    ShopOrderInput,
    'externalId' | 'orderDate' | 'total' | 'currency' | 'buyerNip' | 'buyerName' | 'buyerCompany'
  >,
  invoices: InvoiceLite[],
): InvoiceLite | null {
  const byText = invoices.filter(i => i.text && order.externalId.length >= 8 && i.text.includes(order.externalId))
  if (byText.length === 1) return byText[0]
  const nip = (order.buyerNip ?? '').replace(/\D/g, '')
  const tokens = norm(order.buyerName ?? order.buyerCompany)
    .split(/[^a-z0-9]+/)
    .filter(t => t.length >= 3)
  const hits = invoices.filter(i => {
    if ((i.currency || 'UAH') !== (order.currency || 'UAH')) return false
    if (Math.abs(i.gross - order.total) > 0.005) return false
    if (!i.issueDate) return false
    const d = dayDiff(i.issueDate, order.orderDate)
    if (d < -2 || d > 14) return false
    const invNip = (i.buyerNip ?? '').replace(/\D/g, '')
    if (nip && invNip) return nip === invNip
    const name = norm(i.buyerName)
    return tokens.length > 0 && tokens.every(t => name.includes(t))
  })
  return hits.length === 1 ? hits[0] : null
}

// Pozycje faktury z zamówienia

export interface OrderInvoiceItem {
  name: string
  unit: string
  quantity: number
  unit_price: number
  vat_rate: string
}

/** Pozycje faktury (ceny brutto z Allegro) + dostawa jako osobna pozycja. */
export function orderInvoiceItems(
  order: Pick<ShopOrderInput, 'lines' | 'deliveryCost' | 'total'>,
  vatRate: string,
  deliveryName: string,
  unit = 'шт.',
): OrderInvoiceItem[] {
  const items: OrderInvoiceItem[] = order.lines.map(l => ({
    name: l.name.slice(0, 250),
    unit,
    quantity: l.qty,
    unit_price: round2(l.unitGross),
    vat_rate: vatRate,
  }))
  if (order.deliveryCost > 0)
    items.push({
      name: deliveryName,
      unit: 'посл.',
      quantity: 1,
      unit_price: round2(order.deliveryCost),
      vat_rate: vatRate,
    })
  return items
}

/** Czy suma pozycji zgadza się z kwotą zamówienia (rabaty Allegro, dopłaty) – inaczej faktura wymaga sprawdzenia. */
export function itemsMatchTotal(items: OrderInvoiceItem[], total: number): boolean {
  const sum = round2(items.reduce((s, i) => s + i.quantity * i.unit_price, 0))
  return Math.abs(sum - total) < 0.015
}
