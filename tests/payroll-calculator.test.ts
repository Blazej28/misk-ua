import { describe, it, expect } from 'vitest'
import { calculateSalary, calculateAnnualPit } from '@/lib/payroll-calculator'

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
  it('zlecenie z pełnym ZUS: koszty 20%, bez kwoty zmniejszającej', () => {
    const r = calculateSalary({ ...base, gross_salary: 3000, contract_type: 'civil_law', civil_law_type: 'full_zus' })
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
  it('umowa o dzieło: koszty 20%, a nie 100%', () => {
    const r = calculateSalary({ ...base, gross_salary: 1000, contract_type: 'task_order' })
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
