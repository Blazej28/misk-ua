import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
import { turnover, statements, type LedgerLine, type GlAccountRow } from '@/lib/gl/ledger'
import { DEFAULT_CHART } from '@/lib/gl/chart'

const accounts: GlAccountRow[] = DEFAULT_CHART.map(a => ({
  number: a.number,
  name: a.name,
  type: a.type,
  bs_position: a.bs ?? null,
  bs_position_credit: a.bsCredit ?? null,
  pl_position: a.pl ?? null,
  settlement: !!a.settlement,
}))
let n = 0
const L = (
  journal: string,
  date: string,
  acc: string,
  side: 'Wn' | 'Ma',
  amount: number,
  nip: string | null = null,
): LedgerLine => ({
  entry_id: String(++n),
  entry_no: n,
  journal,
  doc_number: '',
  booking_date: date,
  description: '',
  status: 'posted',
  account_number: acc,
  side,
  amount,
  counterparty_nip: nip,
  counterparty_name: null,
  settlement_doc: null,
  due_date: null,
})

const lines = [
  L('BO', '2026-01-01', '130', 'Wn', 5000),
  L('BO', '2026-01-01', '800', 'Ma', 5000),
  L('SPR', '2026-02-10', '201', 'Wn', 1230, '111'),
  L('SPR', '2026-02-10', '700', 'Ma', 1000),
  L('SPR', '2026-02-10', '222', 'Ma', 230),
  L('ZAK', '2026-03-05', '402', 'Wn', 400),
  L('ZAK', '2026-03-05', '221', 'Wn', 92),
  L('ZAK', '2026-03-05', '202', 'Ma', 492, '222'),
  L('BANK', '2026-03-20', '130', 'Wn', 1230),
  L('BANK', '2026-03-20', '201', 'Ma', 1230, '111'),
]

describe('obroty i salda', () => {
  it('rozdziela BO, obroty okresu i saldo', () => {
    const t = turnover(lines, accounts, '2026-03-01', '2026-03-31')
    const b130 = t.find(r => r.number === '130')!
    expect(b130.boWn).toBe(5000)
    expect(b130.periodWn).toBe(1230)
    expect(b130.saldoWn).toBe(6230)
    const sumWn = t.reduce((s, r) => s + r.cumWn, 0),
      sumMa = t.reduce((s, r) => s + r.cumMa, 0)
    expect(sumWn).toBeCloseTo(sumMa)
  })
})

describe('bilans i RZiS', () => {
  it('bilansuje się, wynik = przychody − koszty', () => {
    const s = statements(lines, accounts, '2026-12-31')
    expect(s.revenue).toBe(1000)
    expect(s.costs).toBe(400)
    expect(s.netResult).toBe(600)
    expect(s.assets).toBe(s.liabilities)
    expect(s.unmapped).toEqual([])
  })
})
