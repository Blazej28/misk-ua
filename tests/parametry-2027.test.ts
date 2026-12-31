import { describe, expect, it } from 'vitest'
import { calculatePayroll, type PayrollEmployeeInput, type PayrollContractInput } from '@/lib/hr/payroll-engine'
import { PAYROLL_DEFAULTS, defaultPayrollParams } from '@/lib/hr/payroll-params'
import { pitParams, pitParamsExact, healthMinForMonth } from '@/lib/pit/params'
import { healthContribution, socialZus, zusParams } from '@/lib/settlement/zus'

/**
 * Parametry roczne 2027 – oczekiwane kwoty policzone RĘCZNIE ze źródeł sprawdzonych 16.12.2026:
 * - minimalne wynagrodzenie 4950 zł, stawka godzinowa 32,30 zł – rozporządzenie RM z 14.09.2026, Dz.U. 2026 poz. 1213
 *   (https://eli.gov.pl/api/acts/DU/2026/1213/text/I/D20261213.pdf),
 * - prognozowane przeciętne 10 033 zł, 30-krotność 300 990 zł – obwieszczenie MRPiPS z 3.11.2026, M.P. 2026 poz. 1098
 *   (https://eli.gov.pl/api/acts/MP/2026/1098/text/I/M20261098.pdf),
 * - limit składki zdrowotnej (liniowy) 15 100 zł – obwieszczenie MFiG z 16.11.2026, M.P. 2026 poz. 1163
 *   (https://eli.gov.pl/eli/MP/2026/1163/ogl/pol/pdf),
 * - minimalna zdrowotna: rok składkowy luty–styczeń; 75% minimalnego tylko w roku 2.2025–1.2026 (art. 4 ustawy
 *   z 6.12.2024, Dz.U. 2024 poz. 1915 – odnośnik w t.j. Dz.U. 2025 poz. 1461), potem 100% minimalnego.
 * Nie znane w dniu testu: kwoty zdrowotnej na ryczałcie 2027 (komunikat Prezesa GUS za IV kw. 2026 – styczeń 2027).
 */

describe('ZUS przedsiębiorcy 2027 (ręcznie)', () => {
  it('pełny ZUS: 60% × 10 033 = 6019,80 zł → 1175,06 + 481,58 + 147,49 + 100,53 + FP 147,49 = 2052,15 zł', () => {
    // 6019,80 × 19,52% = 1175,06496; × 8% = 481,584; × 2,45% = 147,4851; × 1,67% = 100,53066; FP 2,45% = 147,4851
    expect(socialZus({ variant: 'duzy', sickness: true }, zusParams(2027, 3))).toEqual({
      base: 6019.8,
      emerytalna: 1175.06,
      rentowa: 481.58,
      chorobowa: 147.49,
      wypadkowa: 100.53,
      fp: 147.49,
      social: 2052.15,
    })
    expect(socialZus({ variant: 'duzy', sickness: false }, zusParams(2027, 3)).social).toBe(1904.66)
  })
  it('preferencyjny: 30% × 4950 = 1485 zł → 289,87 + 118,80 + 36,38 + 24,80 = 469,85 zł, bez FP', () => {
    // 1485 × 19,52% = 289,872; × 8% = 118,80; × 2,45% = 36,3825; × 1,67% = 24,7995; FP: 1485 < 4950
    expect(socialZus({ variant: 'preferencyjny', sickness: true }, zusParams(2027, 1))).toMatchObject({
      base: 1485,
      emerytalna: 289.87,
      rentowa: 118.8,
      chorobowa: 36.38,
      wypadkowa: 24.8,
      fp: 0,
      social: 469.85,
    })
  })
  it('Fundusz Pracy: podstawa tuż poniżej / równa minimalnemu 2027', () => {
    const p = zusParams(2027, 6)
    expect(socialZus({ variant: 'duzy', sickness: false, baseOverride: 4949.99 }, p).fp).toBe(0)
    // 4950 × 2,45% = 121,275 → 121,28 (zaokrąglenie połówki w górę)
    expect(socialZus({ variant: 'duzy', sickness: false, baseOverride: 4950 }, p).fp).toBe(121.28)
  })
  it('styczeń 2026 a 2027: podstawy z roku miesiąca rozliczenia, nie z daty uruchomienia', () => {
    expect(zusParams(2026, 12)).toMatchObject({ bigBase: 5652, prefBase: 1441.8, minWage: 4806, exact: true })
    expect(zusParams(2027, 1)).toMatchObject({ bigBase: 6019.8, prefBase: 1485, minWage: 4950, exact: true })
  })
})

describe('składka zdrowotna – rok składkowy (dzień przed / w dniu / po zmianie)', () => {
  it('minimum: 12.2026 = 432,54; 1.2027 = 432,54 (rok składkowy 2026); 2.2027 = 9% × 4950 = 445,50', () => {
    expect(healthMinForMonth(pitParams(2026), 1)).toEqual({ amount: 314.96, base: 3499.5 })
    expect(healthMinForMonth(pitParams(2026), 2)).toEqual({ amount: 432.54, base: 4806 })
    expect(healthMinForMonth(pitParams(2026), 12)).toEqual({ amount: 432.54, base: 4806 })
    expect(healthMinForMonth(pitParams(2027), 1)).toEqual({ amount: 432.54, base: 4806 })
    expect(healthMinForMonth(pitParams(2027), 2)).toEqual({ amount: 445.5, base: 4950 })
  })
  it('skala: dochód poniżej / na / powyżej progu minimum (luty 2027)', () => {
    const p = zusParams(2027, 2)
    // 4900 × 9% = 441 < 445,50 → minimum; 4950 × 9% = 445,50; 5000 × 9% = 450
    expect(healthContribution('skala', 4900, 0, 0, p).amount).toBe(445.5)
    expect(healthContribution('skala', 4950, 0, 0, p).amount).toBe(445.5)
    expect(healthContribution('skala', 5000, 0, 0, p).amount).toBe(450)
    // liniowy: 4,9% × 10 000 = 490 > 445,50
    expect(healthContribution('liniowy', 10000, 0, 0, p).amount).toBe(490)
    expect(healthContribution('liniowy', 9000, 0, 0, p).amount).toBe(445.5)
  })
  it('PIT 2027: minimalne 4950, limit zdrowotnej liniowy 15 100; ryczałt zdrowotna oznaczony jako nieogłoszony', () => {
    const p = pitParams(2027)
    expect(p.minWage).toBe(4950)
    expect(p.linearHealthLimit).toBe(15_100)
    expect(p.scaleThreshold).toBe(120_000)
    expect(p.pending).toEqual(['healthRyczalt'])
    expect(pitParamsExact(2027)).toBe(true)
  })
  it('rok bez parametrów (2028) nie jest liczony po cichu: pending = rok, zusParams.exact = false', () => {
    expect(pitParamsExact(2028)).toBe(false)
    expect(pitParams(2028).pending).toEqual(['rok'])
    expect(zusParams(2028, 1).exact).toBe(false)
  })
})

describe('płace 2027 – minimalne wynagrodzenie 4950 zł (ręcznie)', () => {
  const employee: PayrollEmployeeInput = {
    id: 'e',
    name: 'Test',
    birthDate: '1980-01-01',
    pesel: null,
    pit2: true,
    ppk: false,
    elevatedCosts: false,
    youthRelief: false,
    student: false,
    voluntarySickness: false,
    fpRelief: false,
  }
  const contract: PayrollContractInput = {
    id: 'c',
    type: 'employment_contract',
    salary: 4950,
    salaryType: 'monthly',
    hoursPerWeek: 40,
    startDate: '2020-01-01',
    endDate: null,
  }
  it('parametry płacowe 2027 zgodne z Dz.U. 2026 poz. 1213 i M.P. 2026 poz. 1098', () => {
    expect(defaultPayrollParams(2027)).toMatchObject({ exact: true, params: { minWage: 4950, annualCap: 300_990 } })
    expect(PAYROLL_DEFAULTS[2027].annualCap).toBe(30 * 10_033)
  })
  it('netto 3703,93: społeczne 678,65, zdrowotna 384,42, PIT 183; pracodawca 1013,77', () => {
    // E 9,76% × 4950 = 483,12; R 1,5% = 74,25; C 2,45% = 121,275 → 121,28; razem 678,65
    // zdrowotna 9% × (4950 − 678,65 = 4271,35) = 384,4215 → 384,42
    // podstawa PIT 4950 − 678,65 − 250 = 4021,35 → 4021; 12% = 482,52 − 300 = 182,52 → 183
    // netto 4950 − 678,65 − 384,42 − 183 = 3703,93
    // pracodawca: E 483,12; R 6,5% 321,75; W 1,67% 82,665 → 82,67; FP 121,28; FGŚP 0,10% 4,95 → 1013,77
    const r = calculatePayroll({
      month: '2027-03',
      employee,
      contract,
      absences: [],
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      accidentRatePct: 1.67,
      params: PAYROLL_DEFAULTS[2027],
    })
    expect([r.socialEmployee, r.health, r.taxBase, r.pit, r.net]).toEqual([678.65, 384.42, 4021, 183, 3703.93])
    expect(r.employerCost).toBe(1013.77)
  })
  it('30-krotność 2027: do limitu zostało 1000 zł → emerytalna i rentowa tylko od 1000 zł, chorobowa od całości', () => {
    // E 9,76% × 1000 = 97,60; R 1,5% × 1000 = 15,00; C 2,45% × 4950 = 121,28 → 233,88
    const r = calculatePayroll({
      month: '2027-11',
      employee,
      contract,
      absences: [],
      ytd: { socialBase: 300_990 - 1000, taxBase: 0, youthExempt: 0 },
      accidentRatePct: 1.67,
      params: PAYROLL_DEFAULTS[2027],
    })
    expect(r.socialEmployee).toBe(233.88)
  })
})
