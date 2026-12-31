import { describe, expect, it } from 'vitest'
import { calculatePayroll, type PayrollAbsenceInput, type PayrollContractInput } from '@/lib/hr/payroll-engine'

/**
 * Święto w sobotę obniża wymiar czasu pracy o 8 godzin (art. 130 § 2 KP). W 2026 r. dotyczy to sierpnia (15.08)
 * i grudnia (26.12): do przepracowania jest 20 dni (160 h), choć dni od poniedziałku do piątku bez świąt jest 21.
 */
const run = (month: string, c: Partial<PayrollContractInput>, absences: Partial<PayrollAbsenceInput>[] = []) =>
  calculatePayroll({
    month,
    employee: {
      birthDate: '1985-01-01',
      pit2: true,
      elevatedCosts: false,
      youthRelief: false,
      ppk: false,
      student: false,
      voluntarySickness: false,
    } as never,
    contract: {
      type: 'employment_contract',
      salary: 8000,
      salaryType: 'monthly',
      hoursPerWeek: 40,
      startDate: '2024-01-01',
      endDate: null,
      ...c,
    } as never,
    absences: absences as never,
    ytd: { socialBase: 0, taxBase: 0, pit: 0, youthIncome: 0 } as never,
  })

describe('święto w sobotę na liście płac', () => {
  it('stawka godzinowa × wymiar miesiąca: grudzień i sierpień 2026 to 160 godzin', () => {
    const hourly = { salary: 50, salaryType: 'hourly' as const }
    expect(run('2026-12', hourly).gross).toBe(8000)
    expect(run('2026-08', hourly).gross).toBe(8000)
    // miesiąc bez święta w sobotę bez zmian: marzec 2026 ma 22 dni robocze
    expect(run('2026-03', hourly).gross).toBe(8800)
    expect(run('2026-12', { ...hourly, hoursPerWeek: 20 }).gross).toBe(4000)
  })

  it('dzień urlopu bezpłatnego w grudniu 2026 zmniejsza pensję o 1/20', () => {
    expect(run('2026-12', {}, [{ type: 'unpaid', from: '2026-12-07', to: '2026-12-07', amount: 0 }]).gross).toBe(7600)
  })

  it('cały miesiąc urlopu bezpłatnego: zero, nigdy kwota ujemna', () => {
    expect(run('2026-12', {}, [{ type: 'unpaid', from: '2026-12-01', to: '2026-12-31', amount: 0 }]).gross).toBe(0)
  })

  it('zatrudnienie od połowy miesiąca: obie części razem dają pełną pensję', () => {
    const a = run('2026-08', { endDate: '2026-08-14' }).gross
    const b = run('2026-08', { startDate: '2026-08-15' }).gross
    expect(a).toBe(4000)
    expect(a + b).toBe(8000)
  })
})
