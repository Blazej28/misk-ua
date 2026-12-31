/**
 * kwoty zaokrąglane połówką od zera na zapisie dziesiętnym (Ordynacja podatkowa
 * art. 63 § 1), a nie przez Math.round na float. Dane syntetyczne, bez bazy.
 */
import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { calculatePayroll, type PayrollContractInput, type PayrollEmployeeInput } from '@/lib/hr/payroll-engine'
import { roundWhole } from '@/lib/utils'

const emp = (o: { ppk?: boolean } = {}): PayrollEmployeeInput => ({
  id: 'e1',
  name: 'Jan Syntetyczny',
  birthDate: '1980-05-10',
  pesel: '80051012345',
  pit2: true,
  ppk: o.ppk ?? false,
  elevatedCosts: false,
  youthRelief: false,
  student: false,
  fpRelief: false,
  voluntarySickness: false,
})
const uop = (salary: number): PayrollContractInput => ({
  id: 'c1',
  type: 'employment_contract',
  salary,
  salaryType: 'monthly',
  hoursPerWeek: 40,
  startDate: '2020-01-01',
  endDate: null,
})
const ytd = { socialBase: 0, taxBase: 0, youthExempt: 0 }

describe('podstawa PIT z listy płac do pełnych złotych (połówka w górę)', () => {
  it.each([
    [9019.83, true, 7669],
    [16770.14, true, 14473],
    [18089.19, true, 15631],
    [36805.44, true, 32062],
  ])('pensja %s zł (PPK: %s) → podstawa %s zł', (salary, ppk, base) => {
    const r = calculatePayroll({ month: '2026-03', employee: emp({ ppk }), contract: uop(salary), absences: [], ytd })
    expect(r.taxBase).toBe(base)
  })

  it('roundWhole: szum float przy połówce nie zmienia wyniku, a 0,4999 nadal w dół', () => {
    expect(roundWhole(7668.499999999999)).toBe(7669)
    expect(roundWhole(-0.5)).toBe(-1)
    expect(roundWhole(100.4999)).toBe(100)
    expect(roundWhole(100.5)).toBe(101)
  })

  it('w płacach i PIT nie ma już Math.round do pełnych złotych', () => {
    for (const f of [
      'lib/hr/payroll-engine.ts',
      'lib/pit/advances.ts',
      'lib/pit/annual.ts',
      'lib/payroll-calculator.ts',
    ]) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/const r0 = \(n: number\) => Math\.round\(n\)/)
    }
  })
})

describe('kwoty pieniężne przez round2, nie Math.round(x * 100) / 100', () => {
  it.each([
    'app/api/pit-roczne/route.ts',
    'lib/invoicing/recurring.ts',
    'lib/hr/employment-contract.ts',
    'lib/assets/server.ts',
    'lib/gl/store.ts',
  ])('%s: bez lokalnego Math.round(x * 100) / 100', f => {
    expect(readFileSync(f, 'utf8')).not.toMatch(/Math\.round\([^;]*\*\s*100\)\s*\/\s*100/)
  })

  it('liczba lokalnych Math.round(x * 100) / 100 w lib, app i components nie rośnie (nowy kod używa round2)', () => {
    const pattern = /Math\.round\([^;]*\*\s*100\)\s*\/\s*100/g
    let count = 0
    for (const dir of ['lib', 'app', 'components'])
      for (const f of readdirSync(dir, { recursive: true }) as string[]) {
        if (!/\.(ts|tsx)$/.test(f)) continue
        for (const line of readFileSync(`${dir}/${f}`, 'utf8').split('\n')) count += line.match(pattern)?.length ?? 0
      }
    // 16.12.2026 po tej poprawce: 263. Zmniejszaj przy kolejnych zamianach na round2, nie zwiększaj.
    expect(count).toBeLessThanOrEqual(263)
  })
})
