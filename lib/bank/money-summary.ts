import { round2 } from '@/lib/utils'

// Kafel „Pieniądze” na Panelu klienta (17.12.2026): ile firma ma na rachunkach.
// Ta sama kolejność źródeł co kafelki w Pieniądze → Rachunki firmy:
// 1) saldo z połączenia z bankiem (dostępne środki), 2) suma operacji w MiSK (z saldem otwarcia, gdy jest).
// Rachunek VAT bez salda z banku pomijamy w sumie (na stronie rachunków liczy się go osobno z przeksięgowań).

export type MoneyAccountIn = {
  id: string
  name: string | null
  bank_name: string | null
  currency: string | null
  kind: string | null
  status: string | null
  opening_balance?: number | string | null
  opening_balance_date?: string | null
}
export type BankBalanceIn = {
  bank_account_id: string | null
  balance_amount: number | string | null
  balance_at: string | null
}
export type AccountSumIn = {
  bank_account_id: string
  total: number | string
  after_opening: number | string
  tx_count: number | string
  last_date: string | null
}

export type MoneyAccount = {
  id: string
  name: string
  currency: string
  amount: number | null
  source: 'bank' | 'misk' | 'none'
  /** dzień, na który jest saldo (z banku albo data ostatniej operacji) */
  at: string | null
  /** rachunek VAT: z tych pieniędzy można zapłacić tylko VAT, podatki i ZUS */
  vat?: boolean
}

export type MoneySummary = {
  accounts: MoneyAccount[]
  /** suma w złotych z rachunków PLN */
  totalPln: number
  /** sumy rachunków w walutach obcych (bez przeliczania) */
  foreign: { currency: string; amount: number }[]
  /** rachunki bez salda (np. VAT bez połączenia z bankiem, brak operacji) */
  withoutBalance: number
  /** najstarsza data salda wliczonego do sumy – „stan na” */
  oldest: string | null
}

export function summarizeMoney(
  accounts: MoneyAccountIn[],
  balances: BankBalanceIn[],
  sums: AccountSumIn[],
): MoneySummary {
  // Najnowsze saldo z banku dla każdego rachunku
  const bank = new Map<string, { amount: number; at: string }>()
  for (const b of balances) {
    if (!b.bank_account_id || b.balance_amount == null || b.balance_amount === '' || !b.balance_at) continue
    const prev = bank.get(b.bank_account_id)
    if (!prev || b.balance_at > prev.at)
      bank.set(b.bank_account_id, { amount: Number(b.balance_amount), at: b.balance_at })
  }
  const sumBy = new Map(sums.map(s => [s.bank_account_id, s]))

  const out: MoneyAccount[] = []
  for (const a of accounts) {
    if (a.status === 'rejected') continue
    const currency = a.currency || 'UAH'
    const name = a.name || a.bank_name || (a.kind === 'vat' ? 'Rachunek VAT' : 'Rachunek')
    const vat = a.kind === 'vat'
    const b = bank.get(a.id)
    if (b) {
      out.push({ id: a.id, name, currency, amount: round2(b.amount), source: 'bank', at: b.at.slice(0, 10), vat })
      continue
    }
    const s = sumBy.get(a.id)
    if (vat || !s || Number(s.tx_count) === 0) {
      out.push({ id: a.id, name, currency, amount: null, source: 'none', at: null, vat })
      continue
    }
    const opening = a.opening_balance != null && a.opening_balance !== '' && a.opening_balance_date
    const amount = opening ? Number(a.opening_balance) + Number(s.after_opening) : Number(s.total)
    out.push({ id: a.id, name, currency, amount: round2(amount), source: 'misk', at: s.last_date, vat })
  }

  const counted = out.filter(a => a.amount != null)
  const foreign = new Map<string, number>()
  for (const a of counted)
    if (a.currency !== 'UAH') foreign.set(a.currency, round2((foreign.get(a.currency) ?? 0) + a.amount!))
  const dates = counted.map(a => a.at).filter((d): d is string => !!d)
  return {
    accounts: out,
    totalPln: round2(counted.filter(a => a.currency === 'UAH').reduce((s, a) => s + a.amount!, 0)),
    foreign: [...foreign].map(([currency, amount]) => ({ currency, amount })),
    withoutBalance: out.length - counted.length,
    oldest: dates.length ? dates.sort()[0] : null,
  }
}
