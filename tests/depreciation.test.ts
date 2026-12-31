import { describe, expect, it } from 'vitest'
import { depreciationPlan, depreciationForYear } from '@/lib/assets/depreciation'

const base = { id: 'a', name: 'Laptop', commissioning_date: '2026-03-15' }

describe('amortyzacja', () => {
  it('liniowa od miesiąca po przyjęciu do pełnego umorzenia', () => {
    const plan = depreciationPlan({ ...base, initial_value: 12_000, method: 'linear', rate: 30 })
    expect(plan[0].month).toBe('2026-04')
    expect(plan[0].amount).toBe(300)
    expect(plan.reduce((s, e) => s + e.amount, 0)).toBeCloseTo(12_000, 2)
    expect(plan.at(-1)!.net).toBe(0)
  })
  it('jednorazowa w miesiącu przyjęcia', () => {
    const plan = depreciationPlan({ ...base, initial_value: 8_000, method: 'one_time', rate: 0 })
    expect(plan).toEqual([expect.objectContaining({ month: '2026-03', amount: 8000 })])
  })
  it('degresywna przechodzi na liniową', () => {
    const plan = depreciationPlan({
      ...base,
      commissioning_date: '2025-12-10',
      initial_value: 100_000,
      method: 'degressive',
      rate: 20,
      degressive_factor: 2,
    })
    expect(plan[0].amount).toBeCloseTo((100_000 * 0.4) / 12, 2)
    const y2027 = plan.filter(e => e.month.startsWith('2027-'))
    expect(y2027[0].amount).toBeCloseTo((60_000 * 0.4) / 12, 2)
    expect(plan.reduce((s, e) => s + e.amount, 0)).toBeCloseTo(100_000, 1)
  })
  it('limit dla samochodu osobowego', () => {
    const y = depreciationForYear(
      { ...base, initial_value: 300_000, method: 'linear', rate: 20, cost_limit: 150_000 },
      2026,
    )
    expect(y[0].amount).toBe(5000)
    expect(y[0].taxCost).toBe(2500)
  })
  it('ulepszenie zwiększa wartość od następnego miesiąca', () => {
    const y = depreciationForYear(
      {
        ...base,
        initial_value: 12_000,
        method: 'linear',
        rate: 20,
        improvements: [{ change_date: '2026-06-10', amount: 6_000 }],
      },
      2026,
    )
    expect(y.find(e => e.month === '2026-06')!.amount).toBe(200)
    expect(y.find(e => e.month === '2026-07')!.amount).toBe(300)
  })
})
