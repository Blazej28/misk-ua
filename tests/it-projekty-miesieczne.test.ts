import { describe, expect, it } from 'vitest'
import { changePercent, costMatrix, lastMonths, toMonthlyCost } from '@/lib/it-projects/monthly-core'

const row = (project: string, provider: string, month: string, amount: number, fx_rate: number | null = 4) =>
  toMonthlyCost(
    { month, amount, currency: 'USD', fx_rate },
    { project_id: project, provider, name: 'Domena' },
    project.toUpperCase(),
  )

describe('koszty projektów po miesiącach', () => {
  const costs = [
    row('a', 'vercel', '2026-11', 10),
    row('a', 'vercel', '2026-12', 20),
    row('a', 'github', '2026-12', 5),
    row('b', 'vercel', '2026-12', 50),
    row('b', 'other', '2026-12', 1, null),
    row('b', 'vercel', '2025-01', 999),
  ]
  const months = lastMonths('2026-12', 3)

  it('miesiące przechodzą przez rok', () => {
    expect(months).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(lastMonths('2027-01', 2)).toEqual(['2026-12', '2027-01'])
  })
  it('według projektu: złote, od najdroższego, bez miesięcy spoza zakresu; brak kursu osobno', () => {
    const m = costMatrix(costs, months, 'project')
    expect(m.rows.map(r => [r.label, r.values, r.total])).toEqual([
      ['B', [null, null, 200], 200],
      ['A', [null, 40, 100], 140],
    ])
    expect(m).toMatchObject({ totals: [0, 40, 300], total: 340, missing: 1 })
  })
  it('według portalu ta sama suma', () => {
    const m = costMatrix(costs, months, 'portal')
    expect(m.rows.map(r => [r.label, r.total])).toEqual([
      ['Vercel', 320],
      ['GitHub', 20],
    ])
    expect(m.total).toBe(340)
  })
  it('zmiana do poprzedniego miesiąca', () => {
    expect(changePercent(150, 100)).toBe(50)
    expect(changePercent(150, 0)).toBeNull()
    expect(changePercent(150, undefined)).toBeNull()
  })
})
