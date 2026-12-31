import { describe, it, expect, vi } from 'vitest'
vi.mock('@/lib/supabase/server', () => ({ createServiceRoleClient: () => ({}) }))
import { statements, type GlAccountRow, type LedgerLine } from '@/lib/gl/ledger'
import { DEFAULT_CHART } from '@/lib/gl/chart'
import { closingEntry, openingEntry } from '@/lib/gl/closing'
import { computeCit, DEFAULT_CIT, monthlyPl } from '@/lib/gl/cit'
import { cashFlow } from '@/lib/gl/cashflow'
import { validateEntry } from '@/lib/gl/auto'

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
  doc: string | null = null,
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
  counterparty_name: nip ? `K${nip}` : null,
  settlement_doc: doc,
  due_date: null,
})

const lines = [
  L('BO', '2026-01-01', '130', 'Wn', 5000),
  L('BO', '2026-01-01', '800', 'Ma', 5000),
  L('SPR', '2026-02-10', '201', 'Wn', 12300, '111', 'FV/1'),
  L('SPR', '2026-02-10', '700', 'Ma', 10000),
  L('SPR', '2026-02-10', '222', 'Ma', 2300),
  L('ZAK', '2026-03-05', '402', 'Wn', 4000),
  L('ZAK', '2026-03-05', '221', 'Wn', 920),
  L('ZAK', '2026-03-05', '202', 'Ma', 4920, '222', 'Z/1'),
  L('PK', '2026-03-31', '409', 'Wn', 1000),
  L('PK', '2026-03-31', '130', 'Ma', 1000),
  L('BANK', '2026-04-20', '130', 'Wn', 12300),
  L('BANK', '2026-04-20', '201', 'Ma', 12300, '111', 'FV/1'),
  L('AM', '2026-04-30', '400', 'Wn', 500),
  L('AM', '2026-04-30', '071', 'Ma', 500),
]

describe('zamknięcie roku', () => {
  it('ZAM zeruje konta wynikowe i przenosi wynik na 860', () => {
    const z = closingEntry(lines, accounts, 2026)!
    expect(validateEntry(z)).toBeNull()
    const l860 = z.lines.find(l => l.account_number === '860')!
    expect(l860).toMatchObject({ side: 'Ma', amount: 4500 }) // zysk 10000 − 4000 − 1000 − 500
  })
  it('BO przenosi salda bilansowe, rozrachunki po dokumentach, wynik na 820', () => {
    const bo = openingEntry(lines, accounts, 2026)!
    expect(validateEntry(bo)).toBeNull()
    expect(bo.booking_date).toBe('2027-01-01')
    expect(bo.lines.find(l => l.account_number === '202')).toMatchObject({
      side: 'Ma',
      amount: 4920,
      settlement_doc: 'Z/1',
      counterparty_nip: '222',
    })
    expect(bo.lines.find(l => l.account_number === '201')).toBeUndefined()
    expect(bo.lines.find(l => l.account_number === '820')).toMatchObject({ side: 'Ma', amount: 4500 })
    // po ZAM wynik idzie z 860 na 820 tak samo
    const z = closingEntry(lines, accounts, 2026)!
    const zl = z.lines.map(l => L('ZAM', '2026-12-31', l.account_number, l.side, l.amount))
    const bo2 = openingEntry([...lines, ...zl], accounts, 2026)!
    expect(bo2.lines.find(l => l.account_number === '820')).toMatchObject({ side: 'Ma', amount: 4500 })
    expect(bo2.lines.some(l => l.account_number === '860')).toBe(false)
  })
})

describe('CIT', () => {
  it('zaliczki miesięczne narastająco z NKUP', () => {
    const pl = monthlyPl(lines, accounts, { '409': 'nkup' })
    const r = computeCit(pl, [], DEFAULT_CIT)
    // luty: dochód 10000 → 1900; marzec: 10000 − 4000 = 6000 → 1140 narast. (409 NKUP) → zaliczka 0
    expect(r.months[1].advance).toBe(1900)
    expect(r.months[2].taxCum).toBe(1140)
    expect(r.months[2].advance).toBe(0)
    expect(r.annual.nkup).toBe(1000)
    expect(r.annual.base).toBe(5500)
    expect(r.annual.tax).toBe(1045)
    expect(r.annual.toPay).toBe(1045 - 1900)
  })
  it('zaliczki kwartalne tylko po kwartale, stawka 9%', () => {
    const r = computeCit(monthlyPl(lines, accounts, {}), [], { ...DEFAULT_CIT, rate: 9, method: 'quarterly' })
    expect(r.months[1].advance).toBe(0)
    expect(r.months[2].advance).toBe(Math.round(5000 * 0.09))
  })
})

describe('przepływy pieniężne', () => {
  it('suma przepływów = zmiana środków pieniężnych', () => {
    const open = statements(
      lines.filter(l => l.journal === 'BO'),
      accounts,
      '2026-01-01',
    )
    const close = statements(lines, accounts, '2026-12-31')
    const cf = cashFlow(open, close)
    const d = cf.rows.find(r => r.key === 'D')!.value
    expect(cf.cashOpen).toBe(5000)
    expect(cf.cashClose).toBe(16300)
    expect(d).toBeCloseTo(11300, 2)
  })
})
