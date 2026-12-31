import { leftToPay } from '@/lib/invoicing/due'
import { round2 as r2 } from '@/lib/utils'

// Kafel „Klienci zalegają” na Panelu klienta (17.12.2026): niezapłacone faktury sprzedaży.
// Dane z tej samej listy co Faktury → Sprzedaż z filtrem „Niezapłacone” (/api/invoicing/invoices?payment=unpaid&include_ksef=1),
// więc kwota na kaflu zgadza się z listą. Proforma nie jest należnością; korekta na minus zmniejsza
// kwotę swojej faktury (corrections_total), a nie jest osobną pozycją.

export type ReceivableRow = {
  id: string
  kind?: string | null
  status?: string | null
  number?: string | null
  buyer_name?: string | null
  due_date?: string | null
  currency?: string | null
  gross_total?: number | null
  gross_pln?: number | null
  /** Korekty na minus (≤ 0): zmniejszają kwotę do zapłaty faktury */
  corrections_total?: number | null
  paid_amount?: number | null
  payment_status?: string | null
  source?: string | null
}

export type ReceivableItem = {
  id: string
  source: string
  number: string | null
  buyer: string | null
  due_date: string | null
  currency: string
  remaining: number
  remaining_pln: number | null
  overdue: boolean
}

export type ReceivablesSummary = {
  count: number
  /** Suma w PLN (faktury w walucie bez kursu nie są wliczone – patrz withoutRate) */
  total: number
  overdueCount: number
  overdueTotal: number
  withoutRate: number
  nextDue: string | null
  items: ReceivableItem[]
}

export function summarizeReceivables(rows: ReceivableRow[], today: string): ReceivablesSummary {
  const items: ReceivableItem[] = []
  for (const r of rows) {
    if (r.kind === 'PRO') continue
    if (r.status && r.status !== 'issued') continue
    if (r.payment_status === 'paid') continue
    const gross = Number(r.gross_total) || 0
    if (gross <= 0) continue
    const remaining = Math.max(0, leftToPay(r))
    if (remaining <= 0.005) continue
    const currency = r.currency || 'UAH'
    const fx = r.gross_pln != null && gross ? Number(r.gross_pln) / gross : currency === 'UAH' ? 1 : null
    items.push({
      id: r.id,
      source: r.source || 'app',
      number: r.number ?? null,
      buyer: r.buyer_name ?? null,
      due_date: r.due_date ?? null,
      currency,
      remaining,
      remaining_pln: fx == null ? null : r2(remaining * fx),
      overdue: !!r.due_date && r.due_date < today,
    })
  }
  // Najpierw po terminie (najstarszy termin na górze), potem z terminem, na końcu bez terminu
  items.sort((a, b) => {
    if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date)
    if (a.due_date) return -1
    if (b.due_date) return 1
    return 0
  })
  const sum = (list: ReceivableItem[]) => r2(list.reduce((s, i) => s + (i.remaining_pln ?? 0), 0))
  const overdue = items.filter(i => i.overdue)
  return {
    count: items.length,
    total: sum(items),
    overdueCount: overdue.length,
    overdueTotal: sum(overdue),
    withoutRate: items.filter(i => i.remaining_pln == null).length,
    nextDue: items.find(i => i.due_date && !i.overdue)?.due_date ?? null,
    items,
  }
}
