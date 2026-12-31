import { describe, expect, it } from 'vitest'
import { calculatePayroll } from '@/lib/hr/payroll-engine'
import { PAYROLL_DEFAULTS } from '@/lib/hr/payroll-params'

describe('choroba przez cały miesiąc', () => {
  const one = (month: string, from: string, to: string) =>
    calculatePayroll({
      month,
      employee: {
        id: 'a',
        name: 'A',
        birthDate: '1985-05-05',
        pesel: null,
        pit2: true,
        ppk: false,
        elevatedCosts: false,
        youthRelief: false,
        student: false,
        voluntarySickness: false,
        fpRelief: false,
      },
      contract: {
        id: 'c',
        type: 'employment_contract',
        salary: 6000,
        salaryType: 'monthly',
        hoursPerWeek: 40,
        startDate: '2020-01-01',
        endDate: null,
      },
      absences: [{ type: 'sick_leave', from, to, amount: 0, paidBy: 'zus', rsaCode: '313' }],
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      params: PAYROLL_DEFAULTS[2027],
    }).salary
  it('luty 2027, 28 dni zwolnienia: brak wynagrodzenia za pracę', () =>
    expect(one('2027-02', '2027-02-01', '2027-02-28')).toBe(0))
  it('marzec 2027, 31 dni', () => expect(one('2027-03', '2027-03-01', '2027-03-31')).toBe(0))
  // 6000 zł / 22 dni robocze (29.03.2027 to Poniedziałek Wielkanocny)
  it('marzec 2027, 30 dni zwolnienia i 1 dzień przepracowany', () =>
    expect(one('2027-03', '2027-03-02', '2027-03-31')).toBe(272.73))
})
