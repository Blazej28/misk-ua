import { describe, expect, it } from 'vitest'
import { amountOrNull, change, grantProgress, grantSummary, lastMonths, moneySummary, monthSeries, projectKpi, shareOf, totals, yearOverYear } from '@/lib/investor/core'

describe('panel inwestora – core', () => {
  it('lastMonths liczy wstecz przez przełom roku', () => {
    expect(lastMonths('2026-02-15', 4)).toEqual(['2025-11', '2025-12', '2026-01', '2026-02'])
  })

  it('monthSeries sumuje w miesiące i pomija spoza zakresu', () => {
    const pts = monthSeries(['2026-01', '2026-02'], [{ date: '2026-01-10', amount: 100 }, { date: '2026-02-01', amount: 50 }, { date: '2025-12-31', amount: 999 }], [{ date: '2026-01-31', amount: 30 }, { date: null, amount: 5 }])
    expect(pts).toEqual([
      { month: '2026-01', revenue: 100, costs: 30, result: 70 },
      { month: '2026-02', revenue: 50, costs: 0, result: 50 },
    ])
    expect(totals(pts)).toEqual({ revenue: 150, costs: 30, result: 120, margin: 80 })
  })

  it('yearOverYear porównuje ostatnie 12 z poprzednimi 12', () => {
    const months = lastMonths('2026-12-11', 24)
    const pts = monthSeries(months, months.map((m, i) => ({ date: `${m}-05`, amount: i < 12 ? 100 : 150 })), [])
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
    expect(s).toEqual({ contributed: 1000, loaned: 500, paidOut: 250, repaid: 100, inBusiness: 1150, cashReturnPct: 25 })
    expect(shareOf(10000, 33.3333)).toBe(3333.33)
    expect(shareOf(10000, null)).toBeNull()
  })

  it('projectKpi: ROI, marża i wykorzystanie budżetu', () => {
    expect(projectKpi({ revenue: 150, costs: 100, planned: 200, revenuePlan: null })).toEqual({ profit: 50, roi: 50, margin: 33.33, budgetUsed: 50 })
    expect(projectKpi({ revenue: 0, costs: 0, planned: null, revenuePlan: null })).toEqual({ profit: 0, roi: null, margin: null, budgetUsed: null })
  })

  it('grantSummary: szanse, przyznane, do wydania i najbliższy termin', () => {
    const base = { amount_requested: null, amount_granted: null, amount_received: null, amount_spent: null, apply_deadline: null, settle_deadline: null }
    const s = grantSummary(
      [
        { ...base, status: 'opportunity', amount_requested: 100000, apply_deadline: '2027-01-31' },
        { ...base, status: 'granted', amount_granted: 50000, amount_received: 20000, amount_spent: 10000, settle_deadline: '2027-01-10' },
        { ...base, status: 'settled', amount_granted: 30000, amount_received: 30000, amount_spent: 30000 },
        { ...base, status: 'rejected', amount_requested: 5000 },
      ],
      '2026-12-11',
    )
    expect(s).toEqual({ pipeline: 100000, granted: 80000, received: 50000, toSpend: 40000, openCount: 1, activeCount: 1, nextDeadline: '2027-01-10' })
    expect(grantProgress({ amount_granted: 50000, amount_spent: 10000 })).toBe(20)
    expect(grantProgress({ amount_granted: null, amount_spent: 1 })).toBeNull()
  })

  it('amountOrNull czyta przecinek i spacje', () => {
    expect(amountOrNull('1 234,5')).toBe(1234.5)
    expect(amountOrNull('-3')).toBeNull()
    expect(amountOrNull('')).toBeNull()
  })
})
