/**
 * Rozliczenia międzyokresowe kosztów czynne (RMK, konto 640): koszt zapłacony z góry (ubezpieczenie, licencja,
 * prenumerata) rozlicza się w koszty równymi ratami przez okres, którego dotyczy (art. 39 ustawy o rachunkowości).
 * Dowody PK powstają przy „Generuj z dokumentów” za dany miesiąc:
 *  - pierwszy miesiąc (gdy transfer): Wn 640 / Ma konto kosztu – przeniesienie kosztu z faktury na RMK,
 *  - każdy miesiąc okresu: Wn konto kosztu / Ma 640 – rata (ostatnia wyrównuje grosze).
 * Bez zależności serwerowych.
 */

import { round2 } from '@/lib/utils'
import type { GlEntryInput } from './auto'

export interface Prepayment {
  id: string
  name: string
  doc_number?: string | null
  cost_account: string
  rmk_account: string
  amount: number
  /** RRRR-MM */
  start_month: string
  months: number
  transfer: boolean
}

const idx = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1
const lastDay = (m: string) => {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0))
  return d.toISOString().slice(0, 10)
}

/** Rata za miesiąc (0, gdy miesiąc poza okresem). */
export function rmkInstallment(p: Pick<Prepayment, 'amount' | 'start_month' | 'months'>, month: string): number {
  const i = idx(month) - idx(p.start_month)
  if (i < 0 || i >= p.months) return 0
  const rate = round2(p.amount / p.months)
  return i === p.months - 1 ? round2(p.amount - rate * (p.months - 1)) : rate
}

/** Stan na koniec miesiąca: rozliczono i pozostało na 640. */
export function rmkStatus(p: Pick<Prepayment, 'amount' | 'start_month' | 'months'>, month: string) {
  const n = Math.max(0, Math.min(p.months, idx(month) - idx(p.start_month) + 1))
  let settled = 0
  for (let i = 0; i < n; i++) {
    const m = idx(p.start_month) + i
    settled += rmkInstallment(p, `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`)
  }
  settled = round2(settled)
  const endIdx = idx(p.start_month) + p.months - 1
  return {
    installments: n,
    settled,
    remaining: round2(p.amount - settled),
    endMonth: `${Math.floor(endIdx / 12)}-${String((endIdx % 12) + 1).padStart(2, '0')}`,
  }
}

/** Dowody PK harmonogramów RMK za miesiąc (RRRR-MM). */
export function rmkEntries(list: Prepayment[], month: string): GlEntryInput[] {
  const out: GlEntryInput[] = []
  const date = lastDay(month)
  for (const p of list) {
    const label = p.doc_number ? `${p.name} (${p.doc_number})` : p.name
    if (p.transfer && month === p.start_month)
      out.push({
        journal: 'PK',
        doc_number: `RMK/${month}/${p.id.slice(0, 6)}/P`,
        doc_date: `${month}-01`,
        booking_date: `${month}-01`,
        description: `Przeniesienie na RMK: ${label}`,
        source_key: `rmk:${p.id}:start`,
        lines: [
          { account_number: p.rmk_account, side: 'Wn', amount: round2(p.amount) },
          { account_number: p.cost_account, side: 'Ma', amount: round2(p.amount) },
        ],
      })
    const amount = rmkInstallment(p, month)
    if (!amount) continue
    const no = idx(month) - idx(p.start_month) + 1
    out.push({
      journal: 'PK',
      doc_number: `RMK/${month}/${p.id.slice(0, 6)}`,
      doc_date: date,
      booking_date: date,
      description: `Rozliczenie RMK ${no}/${p.months}: ${label}`,
      source_key: `rmk:${p.id}:${month}`,
      lines: [
        { account_number: p.cost_account, side: 'Wn', amount },
        { account_number: p.rmk_account, side: 'Ma', amount },
      ],
    })
  }
  return out
}
