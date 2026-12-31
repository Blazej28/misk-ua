/**
 * „Historia rachunku” (szczegóły rachunku): lista zawsze chronologiczna, jak w banku (bez zwijania w grupy).
 * Płatności zbiorcze są rozpoznawane tylko po to, żeby przy operacji pokazać znaczek:
 *  - kilka operacji rozliczonych tą samą fakturą → „płatność 2 z 3”,
 *  - ≥3 operacje bez dokumentu u jednego sprzedawcy (np. płatności kartą za reklamy Facebook) → „Dopnij jedną fakturę do wszystkich (N)”.
 */

import { round2 } from '@/lib/utils'

export interface Pay {
  invoice_id: string | null
  ksef_invoice_id: string | null
  amount: number
  number?: string | null
  party?: string | null
  purchase?: boolean
}
export interface Doc {
  id: string
  document_type: string | null
  name: string | null
  counterparty: string | null
  amount: number | null
}
export interface Cand {
  source: string
  id: string
  number: string | null
  seller_name?: string | null
  buyer_name?: string | null
  issue_date: string | null
  currency: string
  gross: number
  remaining: number
  amount: number
  score: number
}
export interface HistoryTx {
  id: string
  booking_date: string
  amount: number
  matched_amount: number
  currency: string
  counterparty_name: string | null
  title: string | null
  status: 'new' | 'matched' | 'ignored'
  transfer_kind?: string | null
  payments?: Pay[]
  docs?: Doc[]
  candidates?: Cand[]
}

/** Płatności zbiorcze: kilka operacji z tą samą fakturą albo seria płatności kartą u jednego sprzedawcy bez dokumentu. */
export interface TxGroup {
  key: string
  bare: boolean
  pay?: Pay
  merchant?: string
  /** Operacje grupy od najnowszej (kolejność jak w historii). */
  txs: HistoryTx[]
  sum: number
}

export const payHref = (p: Pay) =>
  p.invoice_id ? `/invoices/${p.invoice_id}` : p.ksef_invoice_id ? `/ksef/${p.ksef_invoice_id}` : null
export const payKey = (p: Pay) =>
  p.invoice_id ? `app:${p.invoice_id}` : p.ksef_invoice_id ? `ksef:${p.ksef_invoice_id}` : null
export const isTransfer = (t: HistoryTx) => t.transfer_kind === 'own' || t.transfer_kind === 'vat'
/** Operacja bez dokumentu: nierozliczona, bez podpiętego pliku, nie przelew własny. */
export const needsDocument = (t: HistoryTx) =>
  t.status === 'new' && !isTransfer(t) && Math.abs(t.amount) - t.matched_amount > 0.005 && !(t.docs?.length ?? 0)

/** Sprzedawca z płatności kartą: „DublinFACEBK *WBQ6YEE974IE CARD-PAYMENT” → „DUBLINFACEBK”. */
export function merchantKey(t: Pick<HistoryTx, 'title' | 'counterparty_name'>): string | null {
  const title = (t.title ?? '').trim()
  const star = title.indexOf('*')
  if (star > 2)
    return (
      title
        .slice(0, star)
        .replace(/[\d\s]+$/, '')
        .trim()
        .toUpperCase() || null
    )
  const cp = (t.counterparty_name ?? '').trim()
  return cp ? cp.toUpperCase() : null
}

/** Najnowsze na górze, jak w banku (stabilnie – operacje z tego samego dnia zostają w kolejności z serwera). */
export function chronological<T extends Pick<HistoryTx, 'booking_date'>>(txs: T[]): T[] {
  return txs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.booking_date < b.t.booking_date ? 1 : a.t.booking_date > b.t.booking_date ? -1 : a.i - b.i))
    .map(x => x.t)
}

/** Płatności zbiorcze (bez zmiany kolejności listy): ≥2 operacje z tą samą fakturą, ≥3 płatności bez dokumentu u jednego sprzedawcy. */
export function findGroups(txs: HistoryTx[]): TxGroup[] {
  const byDoc = new Map<string, HistoryTx[]>()
  for (const t of txs) {
    const keys = new Set((t.payments ?? []).map(payKey).filter((k): k is string => !!k))
    for (const k of keys) byDoc.set(k, [...(byDoc.get(k) ?? []), t])
  }
  const byMerchant = new Map<string, HistoryTx[]>()
  for (const t of txs) {
    if (!needsDocument(t) || t.amount > 0) continue
    const k = merchantKey(t)
    if (k) byMerchant.set(k, [...(byMerchant.get(k) ?? []), t])
  }
  const used = new Set<string>()
  const groups: TxGroup[] = []
  for (const [k, list] of byDoc) {
    if (list.length < 2 || list.some(t => used.has(t.id))) continue
    const pay = list[0].payments!.find(x => payKey(x) === k)!
    for (const t of list) used.add(t.id)
    groups.push({ key: k, bare: false, pay, txs: list, sum: round2(list.reduce((s, t) => s + t.amount, 0)) })
  }
  for (const [k, all] of byMerchant) {
    const list = all.filter(t => !used.has(t.id))
    if (list.length < 3) continue
    for (const t of list) used.add(t.id)
    groups.push({
      key: `m:${k}`,
      bare: true,
      merchant: k,
      txs: list,
      sum: round2(list.reduce((s, t) => s + t.amount, 0)),
    })
  }
  return groups
}

/** Operacja → jej płatność zbiorcza (do znaczka przy wierszu; lista zostaje chronologiczna). */
export function groupIndex(txs: HistoryTx[]): Map<string, TxGroup> {
  const m = new Map<string, TxGroup>()
  for (const g of findGroups(txs)) for (const t of g.txs) m.set(t.id, g)
  return m
}
