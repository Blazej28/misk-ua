import { describe, it, expect } from 'vitest'
import { defaultPayrollParams, mergePayrollParams, diffPayrollParams } from '@/lib/hr/payroll-params'
import { calculatePayroll } from '@/lib/hr/payroll-engine'

describe('parametry płacowe', () => {
  it('rok bez parametrów bierze poprzedni i oznacza do sprawdzenia', () => {
    const r = defaultPayrollParams(2028)
    expect(r.exact).toBe(false)
    expect(r.params.minWage).toBe(4950)
    expect(r.params.year).toBe(2028)
    expect(defaultPayrollParams(2027).params.annualCap).toBe(300_990)
  })
  it('zmiana administratora nadpisuje tylko znane pola', () => {
    const base = defaultPayrollParams(2026).params
    const m = mergePayrollParams(base, { minWage: 5000, 'rates.fp': 2, hack: 1, 'rates.health': -5 })
    expect(m.minWage).toBe(5000)
    expect(m.rates.fp).toBe(2)
    expect(m.rates.health).toBe(9)
    expect(base.minWage).toBe(4806)
  })
  it('zapisujemy tylko różnice od ustawowych', () => {
    const base = defaultPayrollParams(2026).params
    expect(diffPayrollParams(base, { minWage: 4806, 'rates.taxLow': 11 })).toEqual({ 'rates.taxLow': 11 })
  })
  it('silnik liczy ze zmienionych stawek', () => {
    const params = mergePayrollParams(defaultPayrollParams(2026).params, { 'rates.taxLow': 10 })
    const r = calculatePayroll({
      month: '2026-03',
      params,
      absences: [],
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      employee: {
        id: 'e',
        name: 'x',
        birthDate: '1980-01-01',
        pesel: null,
        pit2: true,
        ppk: false,
        elevatedCosts: false,
        youthRelief: true,
        student: false,
        voluntarySickness: true,
        fpRelief: false,
      },
      contract: {
        id: 'c',
        type: 'employment_contract',
        salary: 5000,
        salaryType: 'monthly',
        hoursPerWeek: 40,
        startDate: '2020-01-01',
        endDate: null,
      },
    })
    expect(r.pit).toBe(Math.round(4065 * 0.1 - 300))
  })
})
