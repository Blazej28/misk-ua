import { describe, it, expect } from 'vitest'
import { calculateSalary, calculateAnnualPit } from '@/lib/payroll-calculator'
import { calculatePayroll } from '@/lib/hr/payroll-engine'

const base = { pay_month: 1, pay_year: 2026 }

describe('kalkulator wynagrodzeń 2026', () => {
  it('umowa o pracę 5000 zł bez PPK: netto 3738,19 zł', () => {
    const r = calculateSalary({ ...base, gross_salary: 5000, contract_type: 'employment_contract', ppk: false })
    expect(r.zus_employee).toBe(685.5)
    expect(r.health_insurance).toBe(388.31)
    expect(r.pit_tax).toBe(188)
    expect(r.net_salary).toBe(3738.19)
    // pracodawca: 9,76 + 6,5 + 1,67 + 2,45 + 0,10 = 20,48%
    expect(r.zus_employer).toBe(1024)
  })
  it('umowa o pracę z PPK: PPK pracodawcy zwiększa podstawę PIT', () => {
    const r = calculateSalary({ ...base, gross_salary: 5000, contract_type: 'employment_contract' })
    expect(r.zus_ppk).toBe(100)
    expect(r.pit_tax).toBe(197)
    expect(r.net_salary).toBe(3629.19)
  })
  it('poniżej minimalnego wynagrodzenia bez Funduszu Pracy', () => {
    const r = calculateSalary({ ...base, gross_salary: 3000, contract_type: 'employment_contract', ppk: false })
    expect(r.zus_employer).toBe(r2(3000 * 0.1803))
  })
  it('zlecenie z pełnym ZUS bez PIT-2: koszty 20%, bez kwoty zmniejszającej', () => {
    const r = calculateSalary({
      ...base,
      gross_salary: 3000,
      contract_type: 'civil_law',
      civil_law_type: 'full_zus',
      pit2: false,
    })
    expect(r.zus_employee).toBe(411.3)
    expect(r.health_insurance).toBe(232.98)
    expect(r.pit_tax).toBe(249)
  })
  it('zlecenie studenta do 26 lat bez składek i PIT', () => {
    const r = calculateSalary({ ...base, gross_salary: 3000, contract_type: 'civil_law', civil_law_type: 'student' })
    expect(r.net_salary).toBe(3000)
  })
  it('umowa do 200 zł: podatek zryczałtowany 12%', () => {
    const r = calculateSalary({ ...base, gross_salary: 200, contract_type: 'task_order' })
    expect(r.pit_tax).toBe(24)
  })
  it('zlecenie z PIT-2 i bez chorobowej: te same kwoty co lista płac', () => {
    const r = calculateSalary({
      ...base,
      gross_salary: 3000,
      contract_type: 'civil_law',
      civil_law_type: 'full_zus',
      sickness: false,
    })
    expect(r.zus_employee).toBe(337.8)
    expect(r.pit_tax).toBe(0)
  })
  it('umowa o pracę: ulga dla młodych i bez PIT-2', () => {
    const young = calculateSalary({
      ...base,
      gross_salary: 5000,
      contract_type: 'employment_contract',
      ppk: false,
      youth_relief: true,
    })
    expect(young.pit_tax).toBe(0)
    const noPit2 = calculateSalary({ ...base, gross_salary: 5000, contract_type: 'employment_contract', ppk: false })
    const without = calculateSalary({
      ...base,
      gross_salary: 5000,
      contract_type: 'employment_contract',
      ppk: false,
      pit2: false,
    })
    expect(without.pit_tax - noPit2.pit_tax).toBe(300)
  })
  it('umowa o dzieło bez PIT-2: koszty 20%, a nie 100%', () => {
    const r = calculateSalary({ ...base, gross_salary: 1000, contract_type: 'task_order', pit2: false })
    expect(r.costs_amount).toBe(200)
    expect(r.pit_tax).toBe(96)
    expect(r.net_salary).toBe(904)
  })
  it('roczny PIT wg skali', () => {
    expect(calculateAnnualPit(30_000)).toBe(0)
    expect(calculateAnnualPit(100_000)).toBe(8400)
    expect(calculateAnnualPit(150_000)).toBe(20_400)
  })
})
const r2 = (n: number) => Math.round(n * 100) / 100

describe('kalkulator = lista płac (D1-01)', () => {
  const emp = {
    id: 'e',
    name: 'Test',
    birthDate: '1980-05-10',
    pesel: null,
    pit2: true,
    ppk: false,
    elevatedCosts: false,
    youthRelief: false,
    student: false,
    voluntarySickness: true,
    fpRelief: false,
  }
  const con = (type: 'employment_contract' | 'civil_law' | 'task_order', salary: number) => ({
    id: 'c',
    type,
    salary,
    salaryType: 'monthly' as const,
    hoursPerWeek: 40,
    startDate: '2026-01-01',
    endDate: null,
  })
  const ytd = { socialBase: 0, taxBase: 0, youthExempt: 0 }
  for (const [type, gross, pit2] of [
    ['employment_contract', 5000, true],
    ['employment_contract', 7300, false],
    ['civil_law', 3000, true],
    ['civil_law', 4100, false],
    ['task_order', 1000, true],
    ['task_order', 2500, false],
  ] as const) {
    it(`${type} ${gross} zł, PIT-2 ${pit2 ? 'tak' : 'nie'}`, () => {
      const calc = calculateSalary({
        gross_salary: gross,
        contract_type: type,
        civil_law_type: type === 'civil_law' ? 'full_zus' : undefined,
        ppk: false,
        pit2,
      } as Parameters<typeof calculateSalary>[0])
      const list = calculatePayroll({
        month: '2026-03',
        employee: { ...emp, pit2 },
        contract: con(type, gross),
        absences: [],
        ytd,
      })
      expect(calc.pit_tax).toBe(list.pit)
      expect(calc.zus_employee).toBe(list.socialEmployee)
      expect(calc.health_insurance).toBe(list.health)
    })
  }
})
