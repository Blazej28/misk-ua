import { describe, it, expect } from 'vitest'
import {
  calculatePayroll,
  workingDays,
  type PayrollEmployeeInput,
  type PayrollContractInput,
} from '@/lib/hr/payroll-engine'

const emp = (x: Partial<PayrollEmployeeInput> = {}): PayrollEmployeeInput => ({
  id: 'e1',
  name: 'Jan Test',
  birthDate: '1980-05-10',
  pesel: '80051012345',
  pit2: true,
  ppk: false,
  elevatedCosts: false,
  youthRelief: true,
  student: false,
  voluntarySickness: true,
  fpRelief: false,
  ...x,
})
const uop = (x: Partial<PayrollContractInput> = {}): PayrollContractInput => ({
  id: 'c1',
  type: 'employment_contract',
  salary: 5000,
  salaryType: 'monthly',
  hoursPerWeek: 40,
  startDate: '2020-01-01',
  endDate: null,
  ...x,
})
const ytd0 = { socialBase: 0, taxBase: 0, youthExempt: 0 }

describe('lista płac – umowa o pracę', () => {
  it('pełny miesiąc 5000 zł: netto 3738,19 zł', () => {
    const r = calculatePayroll({ month: '2026-03', employee: emp(), contract: uop(), absences: [], ytd: ytd0 })
    expect(r.socialEmployee).toBe(685.5)
    expect(r.health).toBe(388.31)
    expect(r.pit).toBe(188)
    expect(r.net).toBe(3738.19)
    expect(r.employerCost).toBe(1024)
  })
  it('karta sportowa ze środków firmy: przychód w ZUS i PIT, nie do wypłaty, plus potrącenie', () => {
    const base = { month: '2026-03', employee: emp(), contract: uop(), absences: [], ytd: ytd0 }
    const withBonus = calculatePayroll({ ...base, bonus: 100 })
    const r = calculatePayroll({ ...base, sportCard: { incomeZus: 100, incomeZfssTaxable: 0, deduction: 80 } })
    expect(r.socialEmployee).toBe(withBonus.socialEmployee)
    expect(r.health).toBe(withBonus.health)
    expect(r.pit).toBe(withBonus.pit)
    expect(r.employerCost).toBe(withBonus.employerCost)
    expect(r.net).toBe(Math.round((withBonus.net - 100 - 80) * 100) / 100)
    expect(r.sportCardIncome).toBe(100)
    expect(r.sportCardDeduction).toBe(80)
  })
  it('karta z ZFŚS ponad zwolnienie: tylko PIT, bez ZUS i zdrowotnej', () => {
    const base = { month: '2026-03', employee: emp(), contract: uop(), absences: [], ytd: ytd0 }
    const plain = calculatePayroll(base)
    const r = calculatePayroll({ ...base, sportCard: { incomeZus: 0, incomeZfssTaxable: 100, deduction: 0 } })
    expect(r.socialEmployee).toBe(plain.socialEmployee)
    expect(r.health).toBe(plain.health)
    expect(r.employerCost).toBe(plain.employerCost)
    expect(r.pit).toBe(plain.pit + 12)
    expect(r.net).toBe(Math.round((plain.net - 12) * 100) / 100)
  })
  it('bez PIT-2 nie odejmuje 300 zł', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ pit2: false }),
      contract: uop(),
      absences: [],
      ytd: ytd0,
    })
    expect(r.pit).toBe(488)
  })
  it('do 26 lat: ulga dla młodych, PIT 0', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ birthDate: '2003-01-01' }),
      contract: uop(),
      absences: [],
      ytd: ytd0,
    })
    expect(r.pit).toBe(0)
    expect(r.youthExempt).toBe(5000)
  })
  it('próg 120 000 zł: nadwyżka 32%', () => {
    const r = calculatePayroll({
      month: '2026-12',
      employee: emp(),
      contract: uop(),
      absences: [],
      ytd: { socialBase: 50000, taxBase: 118000, youthExempt: 0 },
    })
    // podstawa 4065: 2000 × 12% + 2065 × 32% − 300 = 600,8
    expect(r.pit).toBe(601)
  })
  it('limit 30-krotności: bez emerytalnej i rentowej po przekroczeniu', () => {
    const r = calculatePayroll({
      month: '2026-12',
      employee: emp(),
      contract: uop(),
      absences: [],
      ytd: { socialBase: 282600, taxBase: 0, youthExempt: 0 },
    })
    expect(r.socialEmployee).toBe(122.5) // tylko chorobowa 2,45%
  })
  it('L4: pensja minus 1/30 za dzień plus wynagrodzenie chorobowe bez składek społecznych', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp(),
      contract: uop(),
      ytd: ytd0,
      absences: [
        { type: 'sick_leave', from: '2026-03-02', to: '2026-03-11', amount: 1150.4, paidBy: 'payer', rsaCode: '331' },
      ],
    })
    expect(r.salary).toBe(3333.33)
    expect(r.benefits).toBe(1150.4)
    expect(r.socialEmployee).toBe(r2(3333.33 * 0.0976) + r2(3333.33 * 0.015) + r2(3333.33 * 0.0245))
    expect(r.gross).toBe(4483.73)
  })
  it('zatrudnienie od połowy miesiąca: proporcjonalnie do dni roboczych', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp(),
      contract: uop({ startDate: '2026-03-16' }),
      absences: [],
      ytd: ytd0,
    })
    const all = workingDays('2026-03-01', '2026-03-31')
    const part = workingDays('2026-03-16', '2026-03-31')
    expect(r.salary).toBe(r2((5000 / all) * part))
  })
  it('PPK: 2% pracownika, 1,5% pracodawcy w podstawie PIT', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ ppk: true }),
      contract: uop(),
      absences: [],
      ytd: ytd0,
    })
    expect(r.ppkEmployee).toBe(100)
    expect(r.pit).toBe(197)
    expect(r.net).toBe(3629.19)
  })
})

describe('lista płac – umowy cywilne', () => {
  it('zlecenie 3000 zł bez PIT-2: składki z chorobową, koszty 20%', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ pit2: false }),
      contract: uop({ type: 'civil_law', salary: 3000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.socialEmployee).toBe(411.3)
    expect(r.pit).toBe(249)
  })
  it('zlecenie 3000 zł z PIT-2: kwota zmniejszająca jak w rachunkach (D1-01)', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp(),
      contract: uop({ type: 'civil_law', salary: 3000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.pit).toBe(0)
    expect(r.breakdown.reduction).toBe(248.52)
  })
  it('zlecenie bez dobrowolnej chorobowej: tylko emerytalna i rentowa', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ voluntarySickness: false, pit2: false }),
      contract: uop({ type: 'civil_law', salary: 3000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.socialEmployee).toBe(337.8)
    expect(r.breakdown.employee.sickness).toBe(0)
  })
  it('umowa o pracę: chorobowa zawsze, także bez zaznaczenia', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ voluntarySickness: false }),
      contract: uop(),
      absences: [],
      ytd: ytd0,
    })
    expect(r.breakdown.employee.sickness).toBe(122.5)
  })
  it('dzieło 1000 zł z PIT-2: zaliczka 0 zł', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp(),
      contract: uop({ type: 'task_order', salary: 1000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.pit).toBe(0)
    expect(r.net).toBe(1000)
  })
  it('zlecenie studenta do 26 lat: bez składek i PIT', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ birthDate: '2004-02-02', student: true }),
      contract: uop({ type: 'civil_law', salary: 3000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.net).toBe(3000)
  })
  it('dzieło 1000 zł bez PIT-2: koszty 20%, PIT 96 zł', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp({ pit2: false }),
      contract: uop({ type: 'task_order', salary: 1000 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.pit).toBe(96)
    expect(r.net).toBe(904)
  })
  it('umowa do 200 zł: ryczałt 12%', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp(),
      contract: uop({ type: 'task_order', salary: 150 }),
      absences: [],
      ytd: ytd0,
    })
    expect(r.pit).toBe(18)
  })
})
const r2 = (n: number) => Math.round(n * 100) / 100

describe('lista płac – premia', () => {
  it('premia zwiększa podstawę składek i PIT', () => {
    const r = calculatePayroll({
      month: '2026-03',
      employee: emp(),
      contract: uop(),
      absences: [],
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      bonus: 1000,
    })
    expect(r.bonus).toBe(1000)
    expect(r.salary).toBe(6000)
    expect(r.socialEmployee).toBe(822.6)
  })
})
