import { round2 } from '@/lib/utils'

/**
 * Zaliczki w podatku dochodowym i w księgach.
 * Wpłata na poczet dostawy, która nastąpi w kolejnym okresie, nie jest przychodem (art. 14 ust. 3 pkt 1 ustawy o PIT,
 * art. 12 ust. 4 pkt 1 ustawy o CIT). Przychód całego zamówienia powstaje przy fakturze końcowej, a ta ma w sumach
 * tylko resztę po odliczeniu zaliczek – brakującą część bierzemy z zapisanych przy niej faktur zaliczkowych.
 */

export interface AdvanceAmounts {
  id: string
  number?: string | null
  gross_total?: number | string | null
  vat_breakdown?: { net?: number | string | null; vat?: number | string | null }[] | null
}

const num = (v: unknown) => Number(v) || 0

/** Kwota przychodu z jednej zaliczki w walucie faktury: netto, a u zwolnionego z VAT brutto. */
export function advanceValue(a: AdvanceAmounts, vatPayer: boolean): number {
  const rows = a.vat_breakdown ?? []
  if (!rows.length) return vatPayer ? 0 : round2(num(a.gross_total))
  return round2(rows.reduce((s, r) => s + num(r.net) + (vatPayer ? 0 : num(r.vat)), 0))
}

export function advancesValue(list: unknown, vatPayer: boolean): number {
  return round2(((list ?? []) as AdvanceAmounts[]).reduce((s, a) => s + advanceValue(a, vatPayer), 0))
}

/**
 * Kwota przed korektą faktury zaliczkowej (zapłata) albo końcowej (pozostało do zapłaty) – pole P_15ZK w FA(3).
 * Suma korekty to różnica, więc kwota przed = kwota po korekcie − różnica. Null = zwykła faktura albo zwykła korekta.
 */
export function amountBeforeCorrection(inv: {
  kind?: string | null
  gross_total?: number | string | null
  order_total?: number | string | null
  advance_amount?: number | string | null
  advance_invoices?: { gross_total?: number | string | null }[] | null
}): number | null {
  if (inv.kind === 'KOR_ZAL') return round2(num(inv.advance_amount) - num(inv.gross_total))
  if (inv.kind !== 'KOR_ROZ') return null
  const advances = (inv.advance_invoices ?? []).reduce((s, a) => s + num(a.gross_total), 0)
  return round2(num(inv.order_total) - advances - num(inv.gross_total))
}

export interface AdvanceInvoice {
  id: string
  number: string | null
  buyer: string
  gross: number
  orderTotal: number
}

/**
 * Zaliczki, które pokrywają całe zamówienie, a nie ma faktury końcowej. Przy 100% zaliczek nie trzeba jej wystawiać,
 * więc program nie zna dnia dostawy i nie policzy przychodu sam – pokazuje ostrzeżenie.
 */
export function fullyPaidWithoutFinal(advances: AdvanceInvoice[], settled: Set<string>): AdvanceInvoice[][] {
  const orders = new Map<string, AdvanceInvoice[]>()
  const single: AdvanceInvoice[][] = []
  for (const a of advances) {
    if (settled.has(a.id) || a.orderTotal <= 0) continue
    // Jedna zaliczka na 100% to osobne zamówienie, także gdy ten sam nabywca zamówił drugi raz za tyle samo
    if (a.gross >= a.orderTotal - 0.005) {
      single.push([a])
      continue
    }
    const key = `${a.buyer}|${a.orderTotal.toFixed(2)}`
    orders.set(key, [...(orders.get(key) ?? []), a])
  }
  const split = [...orders.values()].filter(l => round2(l.reduce((s, a) => s + a.gross, 0)) >= l[0].orderTotal - 0.005)
  return [...single, ...split]
}
