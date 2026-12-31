import { describe, expect, it } from 'vitest'
import { calculatePayroll, type PayrollContractType } from '@/lib/hr/payroll-engine'
import { chance, int, mulberry32, pick, seedFromEnv, type Rng } from './fuzz-helpers'

/**
 * Red team runda 3 (18.12.2026): niezmienniki listy płac na losowych danych – bez liczenia prawa drugi raz.
 * Bilans netto, grosze, PIT w pełnych złotych, sumy rozbicia składek, brak NaN i ujemnych kwot,
 * a podwyżka o 100 zł nie obniża wypłaty (krańcowe obciążenie < 100%).
 */
const SEED = seedFromEnv(20261218)
const N = 3000
const cents = (x: number) => Math.round(x * 100)
const isCents = (x: number) => Number.isFinite(x) && Math.abs(x * 100 - Math.round(x * 100)) < 1e-6

function input(r: Rng) {
  const type: PayrollContractType = pick(r, ['employment_contract', 'civil_law', 'task_order'] as const)
  const year = int(r, 1955, 2009)
  const employee = {
    id: 'e',
    name: 'Test',
    birthDate: `${year}-${String(int(r, 1, 12)).padStart(2, '0')}-${String(int(r, 1, 28)).padStart(2, '0')}`,
    pesel: '80051012345',
    pit2: chance(r, 0.6),
    ppk: chance(r, 0.3),
    elevatedCosts: chance(r, 0.2),
    youthRelief: chance(r, 0.5),
    student: chance(r, 0.15),
    voluntarySickness: chance(r, 0.5),
    fpRelief: chance(r, 0.1),
  }
  const salary = pick(r, [0, 0.01, 1, 4806, 4806.01, 5000, 9999.99, 20000, 45000, 60000, int(r, 0, 9_000_000) / 100])
  const contract = {
    id: 'c',
    type,
    salary,
    salaryType: 'monthly' as const,
    hoursPerWeek: 40,
    startDate: '2020-01-01',
    endDate: null,
  }
  const month = `2026-${String(int(r, 1, 12)).padStart(2, '0')}`
  const ytd = {
    socialBase: pick(r, [0, 100_000, 259_000, 282_600, 300_000, int(r, 0, 30_000_000) / 100]),
    taxBase: pick(r, [0, 119_000, 120_000, 121_000, int(r, 0, 30_000_000) / 100]),
    youthExempt: pick(r, [0, 85_000, 85_528, 90_000]),
  }
  const bonus = chance(r, 0.3) ? int(r, 0, 2_000_000) / 100 : undefined
  return { month, employee, contract, absences: [], ytd, bonus }
}

describe('lista płac – niezmienniki na losowych danych', () => {
  it(`${N} przypadków (ziarno ${SEED})`, () => {
    const r = mulberry32(SEED)
    const bad: string[] = []
    for (let i = 0; i < N && bad.length < 10; i++) {
      const inp = input(r)
      const x = calculatePayroll(inp)
      const tag = () => JSON.stringify({ i, ...inp, employee: { ...inp.employee, pesel: undefined } })
      const money = [
        x.gross,
        x.socialEmployee,
        x.health,
        x.pit,
        x.ppkEmployee,
        x.employerCost,
        x.net,
        x.costs,
        x.taxBase,
      ]
      if (!money.every(isCents)) bad.push('nie grosze/NaN ' + tag())
      if ([x.socialEmployee, x.health, x.pit, x.ppkEmployee, x.employerCost].some(v => v < 0))
        bad.push('ujemne ' + tag())
      if (!Number.isInteger(x.pit)) bad.push('PIT nie w pełnych zł ' + tag())
      const b = x.breakdown.employee
      if (cents(b.pension + b.disability + b.sickness) !== cents(x.socialEmployee))
        bad.push(`rozbicie E ${b.pension + b.disability + b.sickness} ≠ ${x.socialEmployee} ` + tag())
      const bilans = cents(x.gross) - cents(x.socialEmployee) - cents(x.health) - cents(x.pit) - cents(x.ppkEmployee)
      if (bilans !== cents(x.net))
        bad.push(`netto ${x.net} ≠ brutto − składki − zdrowotna − PIT − PPK (${bilans / 100}) ` + tag())
      if (x.net > x.gross + 0.001) bad.push('netto > brutto ' + tag())
      // podwyżka o 100 zł nie zmniejsza wypłaty
      const up = calculatePayroll({ ...inp, contract: { ...inp.contract, salary: inp.contract.salary + 100 } })
      if (up.net + 0.005 < x.net) bad.push(`podwyżka +100 zł obniża netto ${x.net} → ${up.net} ` + tag())
    }
    expect(bad).toEqual([])
  })
})
