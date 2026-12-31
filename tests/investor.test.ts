import { describe, expect, it } from 'vitest'
import {
  amountOrNull,
  cashCoverageMonths,
  companySignals,
  shareTotals,
  change,
  grantProgress,
  grantSummary,
  lastMonths,
  moneySummary,
  monthSeries,
  projectKpi,
  shareOf,
  totals,
  yearOverYear,
} from '@/lib/investor/core'
import { SIGNAL_TEXT } from '@/lib/investor/texts'

describe('panel inwestora – core', () => {
  it('lastMonths liczy wstecz przez przełom roku', () => {
    expect(lastMonths('2026-02-15', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })

  it('monthSeries sumuje w miesiące i pomija spoza zakresu', () => {
    const pts = monthSeries(
      ['2026-01', '2026-02'],
      [
        { date: '2026-01-10', amount: 100 },
        { date: '2026-02-01', amount: 50 },
        { date: '2025-12-31', amount: 999 },
      ],
      [
        { date: '2026-01-31', amount: 30 },
        { date: null, amount: 5 },
      ],
    )
    expect(pts).toEqual([
      { month: '2026-01', revenue: 100, costs: 30, result: 70 },
      { month: '2026-02', revenue: 50, costs: 0, result: 50 },
    ])
    expect(totals(pts)).toEqual({ revenue: 150, costs: 30, result: 120, margin: 80 })
  })

  it('yearOverYear porównuje ostatnie 12 z poprzednimi 12', () => {
    const months = lastMonths('2026-12-11', 24)
    const pts = monthSeries(
      months,
      months.map((m, i) => ({ date: `${m}-05`, amount: i < 12 ? 100 : 150 })),
      [],
    )
    const y = yearOverYear(pts)
    expect(y.now.revenue).toBe(1800)
    expect(y.before.revenue).toBe(1200)
    expect(y.revenueChange).toBe(50)
    expect(change(10, 0)).toBeNull()
  })

  it('moneySummary: wkłady, wypłaty i zwrot gotówkowy', () => {
    const s = moneySummary([
      { stake_id: 'a', kind: 'contribution', amount: 1000 },
      { stake_id: 'a', kind: 'loan', amount: 500 },
      { stake_id: 'a', kind: 'payout', amount: 250 },
      { stake_id: 'a', kind: 'loan_repayment', amount: 100 },
    ])
    expect(s).toEqual({
      contributed: 1000,
      loaned: 500,
      paidOut: 250,
      repaid: 100,
      inBusiness: 1150,
      cashReturnPct: 25,
    })
    expect(shareOf(10000, 33.3333)).toBe(3333.33)
    expect(shareOf(10000, null)).toBeNull()
  })

  it('projectKpi: ROI, marża i wykorzystanie budżetu', () => {
    expect(projectKpi({ revenue: 150, costs: 100, planned: 200, revenuePlan: null })).toEqual({
      profit: 50,
      roi: 50,
      margin: 33.33,
      budgetUsed: 50,
    })
    expect(projectKpi({ revenue: 0, costs: 0, planned: null, revenuePlan: null })).toEqual({
      profit: 0,
      roi: null,
      margin: null,
      budgetUsed: null,
    })
  })

  it('grantSummary: szanse, przyznane, do wydania i najbliższy termin', () => {
    const base = {
      amount_requested: null,
      amount_granted: null,
      amount_received: null,
      amount_spent: null,
      apply_deadline: null,
      settle_deadline: null,
    }
    const s = grantSummary(
      [
        { ...base, status: 'opportunity', amount_requested: 100000, apply_deadline: '2027-01-31' },
        {
          ...base,
          status: 'granted',
          amount_granted: 50000,
          amount_received: 20000,
          amount_spent: 10000,
          settle_deadline: '2027-01-10',
        },
        { ...base, status: 'settled', amount_granted: 30000, amount_received: 30000, amount_spent: 30000 },
        { ...base, status: 'rejected', amount_requested: 5000 },
      ],
      '2026-12-11',
    )
    expect(s).toEqual({
      pipeline: 100000,
      granted: 80000,
      received: 50000,
      toSpend: 40000,
      openCount: 1,
      activeCount: 1,
      nextDeadline: '2027-01-10',
    })
    expect(grantProgress({ amount_granted: 50000, amount_spent: 10000 })).toBe(20)
    expect(grantProgress({ amount_granted: null, amount_spent: 1 })).toBeNull()
  })

  it('amountOrNull czyta przecinek i spacje', () => {
    expect(amountOrNull('1 234,5')).toBe(1234.5)
    expect(amountOrNull('-3')).toBeNull()
    expect(amountOrNull('')).toBeNull()
  })
})

describe('panel inwestora – sygnały, pokrycie kosztów, udziały', () => {
  const base = {
    today: '2026-12-17',
    now: { revenue: 400000, costs: 300000, result: 100000, margin: 25 },
    revenueChange: 5,
    cash: {
      start: 100000,
      overdue: 10000,
      horizons: [{ days: 90, cautious: 80000, low: { amount: 60000, date: '2027-01-10' } }],
    },
    nextGrantDeadline: null,
  }

  it('cashCoverageMonths: gotówka ÷ średnie koszty miesięczne', () => {
    expect(cashCoverageMonths(100000, 300000)).toBe(4)
    expect(cashCoverageMonths(null, 300000)).toBeNull()
    expect(cashCoverageMonths(5000, 0)).toBeNull()
  })

  it('shareTotals: suma, wolne udziały i przekroczenie 100%', () => {
    expect(shareTotals([50, 25, null])).toEqual({ total: 75, free: 25, over: false })
    expect(shareTotals([60, 50]).over).toBe(true)
    expect(shareTotals([33.3333, 33.3333, 33.3334]).over).toBe(false)
  })

  it('companySignals: spokojna spółka bez sygnałów', () => {
    expect(companySignals(base)).toEqual([])
  })

  it('companySignals: brak gotówki, podatek po terminie, strata, spadek, należności, grant', () => {
    const s = companySignals({
      ...base,
      now: { revenue: 200000, costs: 260000, result: -60000, margin: -30 },
      revenueChange: -35,
      cash: {
        start: 5000,
        overdue: 20000,
        horizons: [{ days: 90, cautious: -8000, low: { amount: -12000, date: '2027-02-01' } }],
      },
      nextGrantDeadline: '2027-01-05',
      taxes: [
        { left: 3000, due_date: '2026-12-10' },
        { left: 0, due_date: '2026-11-10' },
        { left: 900, due_date: '2026-12-20' },
      ],
    })
    expect(s.map(x => x.code)).toEqual([
      'cash_negative',
      'tax_overdue',
      'loss',
      'revenue_drop',
      'overdue_high',
      'grant_deadline',
    ])
    expect(s[0]).toMatchObject({ level: 'danger', value: -12000, date: '2027-02-01' })
    expect(s[1].value).toBe(3000)
  })

  it('companySignals: mało gotówki (poniżej miesiąca kosztów) bez prognozy minusa', () => {
    const s = companySignals({ ...base, cash: { ...base.cash, start: 10000 } })
    expect(s).toEqual([{ code: 'low_coverage', level: 'warn', value: 0.4 }])
  })

  it('treść sygnałów istnieje dla każdego kodu', () => {
    const fmt = { money: (n: number) => `${n} PLN`, date: (d: string | null | undefined) => d ?? '' }
    for (const code of Object.keys(SIGNAL_TEXT) as (keyof typeof SIGNAL_TEXT)[])
      expect(SIGNAL_TEXT[code]({ code, level: 'warn', value: 1, date: '2027-01-01' }, fmt).length).toBeGreaterThan(5)
  })
})
