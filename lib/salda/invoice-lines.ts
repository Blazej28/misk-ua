import type { SettlementLine } from '@/lib/gl/settlements'
import { isOffsetPayment } from '@/lib/invoicing/offset'
import { round2 } from '@/lib/utils'

/**
 * Rozrachunki z samych faktur i zapłat – dla firm bez pełnej księgowości (KPiR, ryczałt). Zamieniamy je na zapisy
 * kont 201/202, dzięki czemu saldo na dzień liczy ten sam kod co w księgach (lib/gl/settlements.ts).
 */

export interface InvoiceDoc {
  id: string
  side: 'sale' | 'purchase'
  number: string
  date: string
  due: string | null
  nip: string | null
  name: string | null
  /** brutto w złotych; korekta na minus ma kwotę ujemną */
  gross: number
  /** numer faktury korygowanej */
  corrects?: string | null
  paidAmount: number
  paid: boolean
  paidAt: string | null
}
export interface InvoicePayment {
  docId: string
  date: string
  amount: number
  method?: string | null
  note?: string | null
  kind?: string | null
}

const digits = (v: string | null) => (v ? v.replace(/\D/g, '') || null : null)

export function invoiceLines(docs: InvoiceDoc[], payments: InvoicePayment[]) {
  const byDoc = new Map<string, InvoicePayment[]>()
  /** część „zapłaty”, która jest korektą, a nie pieniędzmi */
  const byCorrection = new Map<string, number>()
  for (const p of payments) {
    // Zmniejszenie faktury korektą zapisane jako „kompensata”: samą korektę liczymy z jej dokumentu
    if (p.method === 'compensation' && !isOffsetPayment(p)) {
      byCorrection.set(p.docId, (byCorrection.get(p.docId) ?? 0) + Math.abs(p.amount))
      continue
    }
    const l = byDoc.get(p.docId)
    if (l) l.push(p)
    else byDoc.set(p.docId, [p])
  }
  const party = (d: InvoiceDoc) => digits(d.nip) ?? (d.name ?? '').trim().toLowerCase()
  const known = new Set(docs.filter(d => d.gross > 0).map(d => `${d.side}|${party(d)}|${d.number}`))
  const lines: SettlementLine[] = []
  /** faktury zapłacone bez daty zapłaty – przyjmujemy, że zapłacono je w dniu wystawienia */
  let undated = 0
  // Dokumenty przed korektami, żeby korekta zmniejszyła fakturę, a nie założyła osobną pozycję
  const order = [...docs].sort((a, b) => Number(a.gross < 0) - Number(b.gross < 0) || a.date.localeCompare(b.date))
  for (const d of order) {
    if (!d.gross) continue
    const corrected = d.gross < 0 && d.corrects && known.has(`${d.side}|${party(d)}|${d.corrects}`)
    const base = {
      account_number: d.side === 'sale' ? '201' : '202',
      counterparty_nip: digits(d.nip),
      counterparty_name: d.name,
      settlement_doc: corrected ? d.corrects! : d.number,
      due_date: d.due,
    }
    const charge = d.side === 'sale' ? 'Wn' : 'Ma'
    const pay = charge === 'Wn' ? 'Ma' : 'Wn'
    lines.push({ ...base, side: charge, amount: round2(d.gross), booking_date: d.date })
    // zapłata korekty na minus to zwrot pieniędzy, czyli zapis po stronie faktury
    const paySide = d.gross < 0 ? charge : pay
    let sum = 0
    for (const p of byDoc.get(d.id) ?? []) {
      const amount = d.gross < 0 ? Math.abs(p.amount) : p.amount
      sum += amount
      lines.push({ ...base, side: paySide, amount: round2(amount), booking_date: p.date })
    }
    // Zapłata znana tylko z sumy albo statusu faktury (bez wpisu wpłaty)
    const stated = Math.abs(d.paidAmount) || (d.paid ? Math.abs(d.gross) : 0)
    const missing = round2(stated - sum - (byCorrection.get(d.id) ?? 0))
    if (missing > 0.004) {
      if (!d.paidAt) undated++
      lines.push({ ...base, side: paySide, amount: missing, booking_date: d.paidAt ?? d.date })
    }
  }
  return { lines, undated }
}
