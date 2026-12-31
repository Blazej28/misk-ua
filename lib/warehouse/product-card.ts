import type { WarehouseMove } from './store'
import { round2 } from '@/lib/utils'
import { todayInCountry } from '@/lib/today'

export interface PriceEntry {
  date: string
  price: number
  qty: number
  seller: string | null
  invoice: string | null
  invoice_id: string | null
  description: string | null
}
export interface SupplierStat {
  seller: string
  purchases: number
  qty: number
  avg_price: number | null
  min_price: number | null
  last_price: number | null
  last_date: string
}
export interface ProductCard {
  prices: PriceEntry[]
  minPrice: number | null
  maxPrice: number | null
  avgPrice: number | null
  /** Zmiana ceny: ostatni zakup względem pierwszego (w %) */
  priceChangePct: number | null
  suppliers: SupplierStat[]
  /** Inne opisy tego produktu na fakturach */
  descriptions: string[]
  issuedTotal: number
  issued12m: number
  /** Średnie miesięczne zużycie (wydania) od pierwszego wydania */
  monthlyAvg: number | null
  byTarget: { target: string; qty: number }[]
  byMonth: { month: string; qty: number }[]
}

const r3 = (x: number) => Math.round(x * 1000) / 1000

/** Karta produktu z historii ruchów: ceny w czasie, dostawcy, opisy z faktur i zużycie. */
export function productCard(moves: WarehouseMove[], today = todayInCountry()): ProductCard {
  const ins = moves.filter(m => m.kind === 'in')
  const prices: PriceEntry[] = ins
    .filter(m => m.unit_price != null && m.unit_price > 0)
    .map(m => ({
      date: m.move_date,
      price: m.unit_price as number,
      qty: m.qty,
      seller: m.seller_name,
      invoice: m.invoice_number,
      invoice_id: m.ksef_invoice_id,
      description: m.note,
    }))
    .sort((a, b) => b.date.localeCompare(a.date))
  const ps = prices.map(p => p.price)
  const wq = prices.reduce((s, p) => s + p.qty, 0)
  const oldest = prices[prices.length - 1]
  const newest = prices[0]

  const sup = new Map<
    string,
    { n: number; qty: number; value: number; pq: number; min: number | null; last: number | null; date: string }
  >()
  for (const m of ins) {
    const k = m.seller_name?.trim() || 'Nieznany dostawca'
    const a = sup.get(k) ?? { n: 0, qty: 0, value: 0, pq: 0, min: null, last: null, date: '' }
    a.n++
    a.qty += m.qty
    if (m.unit_price != null && m.unit_price > 0) {
      a.value += m.unit_price * m.qty
      a.pq += m.qty
      a.min = a.min == null ? m.unit_price : Math.min(a.min, m.unit_price)
      if (m.move_date >= a.date) a.last = m.unit_price
    }
    if (m.move_date >= a.date) a.date = m.move_date
    sup.set(k, a)
  }
  const suppliers = [...sup.entries()]
    .map(([seller, a]) => ({
      seller,
      purchases: a.n,
      qty: r3(a.qty),
      avg_price: a.pq > 0 ? round2(a.value / a.pq) : null,
      min_price: a.min,
      last_price: a.last,
      last_date: a.date,
    }))
    .sort((a, b) => b.last_date.localeCompare(a.last_date))

  const outs = moves.filter(m => m.kind === 'out')
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`
  const issuedTotal = r3(outs.reduce((s, m) => s + m.qty, 0))
  const issued12m = r3(outs.filter(m => m.move_date > yearAgo).reduce((s, m) => s + m.qty, 0))
  const first = outs.reduce((d, m) => (d === '' || m.move_date < d ? m.move_date : d), '')
  const months = first
    ? (Number(today.slice(0, 4)) - Number(first.slice(0, 4))) * 12 +
      (Number(today.slice(5, 7)) - Number(first.slice(5, 7))) +
      1
    : 0
  const tgt = new Map<string, number>()
  const mon = new Map<string, number>()
  for (const m of outs) {
    const t = m.target?.trim() || 'Bez budowy'
    tgt.set(t, (tgt.get(t) ?? 0) + m.qty)
    const k = m.move_date.slice(0, 7)
    mon.set(k, (mon.get(k) ?? 0) + m.qty)
  }
  const descriptions = [...new Set(ins.map(m => m.note?.trim()).filter((x): x is string => !!x))]
  return {
    prices,
    minPrice: ps.length ? Math.min(...ps) : null,
    maxPrice: ps.length ? Math.max(...ps) : null,
    avgPrice: wq > 0 ? round2(prices.reduce((s, p) => s + p.price * p.qty, 0) / wq) : null,
    priceChangePct:
      oldest && newest && oldest !== newest && oldest.price > 0
        ? Math.round(((newest.price - oldest.price) / oldest.price) * 1000) / 10
        : null,
    suppliers,
    descriptions,
    issuedTotal,
    issued12m,
    monthlyAvg: months > 0 ? r3(issuedTotal / months) : null,
    byTarget: [...tgt.entries()].map(([target, qty]) => ({ target, qty: r3(qty) })).sort((a, b) => b.qty - a.qty),
    byMonth: [...mon.entries()]
      .map(([month, qty]) => ({ month, qty: r3(qty) }))
      .sort((a, b) => a.month.localeCompare(b.month)),
  }
}

/** Podobieństwo nazw (wspólne słowa): do podpowiedzi „ten sam, inaczej opisany”. */
export function nameSimilarity(a: string, b: string): number {
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/ł/g, 'l')
        .split(/[^a-z0-9]+/)
        .filter(w => w.length > 1),
    )
  const A = words(a)
  const B = words(b)
  if (!A.size || !B.size) return 0
  let common = 0
  for (const w of A) if (B.has(w)) common++
  return common / Math.max(A.size, B.size)
}
