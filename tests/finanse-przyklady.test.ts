import { afterEach, describe, expect, it, vi } from 'vitest'
import { calculatePayroll, workingDays } from '@/lib/hr/payroll-engine'
import { healthContribution, socialZus } from '@/lib/settlement/zus'
import { compensationEur, daysLate, lateInterest } from '@/lib/invoicing/late-interest'
import { partialPayment, remaining } from '@/lib/ksef/partial-payment'
import { mulberry32, seedFromEnv } from './fuzz-helpers'

/**
 * przykłady finansowe policzone RĘCZNIE (rozpisane w komentarzach)
 * na parametrach 2026 zapisanych w kodzie (minimalne 4806 zł, prognozowane przeciętne 9420 zł → podstawa 5652 zł,
 * zdrowotna min. od 2.2026 9% × 4806 = 432,54 zł – 75% dotyczyło tylko roku składkowego 2.2025–1.2026).
 * Parametry 2027 – tests/parametry-2027.test.ts.
 */

const SEED = seedFromEnv(20261216)

describe('ZUS przedsiębiorcy 2026 (ręcznie)', () => {
  it('pełny ZUS: podstawa 5652 zł → 1103,27 + 452,16 + 138,47 + 94,39 + FP 138,47 = 1926,76 zł', () => {
    // 5652 × 19,52% = 1103,2704; × 8% = 452,16; × 2,45% = 138,474; × 1,67% = 94,3884; FP × 2,45% = 138,474
    expect(socialZus({ variant: 'duzy', sickness: true })).toEqual({
      base: 5652,
      emerytalna: 1103.27,
      rentowa: 452.16,
      chorobowa: 138.47,
      wypadkowa: 94.39,
      fp: 138.47,
      social: 1926.76,
    })
  })
  it('preferencyjny: 1441,80 zł → 281,44 + 115,34 + 35,32 + 24,08 = 456,18 zł, bez Funduszu Pracy', () => {
    // 1441,80 × 19,52% = 281,43936; × 8% = 115,344; × 2,45% = 35,3241; × 1,67% = 24,07806; FP: podstawa < minimalnej
    expect(socialZus({ variant: 'preferencyjny', sickness: true })).toMatchObject({
      emerytalna: 281.44,
      rentowa: 115.34,
      chorobowa: 35.32,
      wypadkowa: 24.08,
      fp: 0,
      social: 456.18,
    })
  })
  it('zdrowotna: skala 9% i liniowy 4,9% od dochodu po społecznych, minimum 432,54 (od 2.2026); ryczałt – progi 60 000 / 300 000', () => {
    // (10 000 − 1926,76) × 9% = 726,5916 → 726,59; × 4,9% = 395,58876 → poniżej minimum → 432,54
    // minimum od 1.02.2026: 9% × 4806 (100% minimalnego; art. 4 ustawy z 6.12.2024, Dz.U. 2024 poz. 1915 – 75% tylko do 31.01.2026)
    // (10 000 − 1926,76) × 4,9% = 395,59 < 432,54; 20 000 × 4,9% = 980 > minimum
    expect(healthContribution('skala', 10000, 1926.76, 0).amount).toBe(726.59)
    expect(healthContribution('liniowy', 10000, 1926.76, 0).amount).toBe(432.54)
    expect(healthContribution('liniowy', 20000, 0, 0).amount).toBe(980)
    expect(healthContribution('skala', 1000, 1926.76, 0).amount).toBe(432.54)
    expect(healthContribution('liniowy', 0, 0, 0).amount).toBe(432.54)
    expect(healthContribution('ryczalt', 0, 0, 60000).amount).toBe(498.35)
    expect(healthContribution('ryczalt', 0, 0, 60000.01).amount).toBe(830.58)
    expect(healthContribution('ryczalt', 0, 0, 300000).amount).toBe(830.58)
    expect(healthContribution('ryczalt', 0, 0, 300000.01).amount).toBe(1495.04)
  })
})

describe('lista płac 2026 – minimalne wynagrodzenie 4806 zł (ręcznie)', () => {
  it('pracownik: społeczne 658,91, zdrowotna 373,24, PIT 168, netto 3605,85; pracodawca wg składników', () => {
    // E 9,76% 469,0656→469,07; R 1,5% 72,09; C 2,45% 117,747→117,75; razem 658,91
    // zdrowotna 9% × (4806 − 658,91 = 4147,09) = 373,2381 → 373,24
    // podstawa PIT 4806 − 658,91 − 250 = 3897,09 → 3897; 12% = 467,64 − 300 = 167,64 → 168
    // netto 4806 − 658,91 − 373,24 − 168 = 3605,85
    // pracodawca: E 469,07; R 6,5% 312,39; W 1,67% 80,2602→80,26; FP 2,45% 117,75; FGŚP 0,10% 4,806→4,81
    const r = calculatePayroll({
      month: '2026-03',
      employee: {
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
      },
      contract: {
        id: 'c',
        type: 'employment_contract',
        salary: 4806,
        salaryType: 'monthly',
        hoursPerWeek: 40,
        startDate: '2020-01-01',
        endDate: null,
      },
      absences: [],
      ytd: { socialBase: 0, taxBase: 0, youthExempt: 0 },
      accidentRatePct: 1.67,
    })
    expect([r.socialEmployee, r.health, r.taxBase, r.pit, r.net]).toEqual([658.91, 373.24, 3897, 168, 3605.85])
    expect(r.breakdown.employer).toMatchObject({ pension: 469.07, disability: 312.39, accident: 80.26 })
    expect(r.employerCost).toBe(984.28)
  })
})

describe('odsetki i rekompensata (ustawa o przeciwdziałaniu nadmiernym opóźnieniom)', () => {
  it('odsetki proste: 1000 zł × 11,25% × 30/365 = 9,2465… → 9,25; 0 dni lub ujemna kwota → 0', () => {
    expect(lateInterest(1000, 11.25, 30)).toBe(9.25)
    expect(lateInterest(1000, 11.25, 0)).toBe(0)
    expect(lateInterest(-1000, 11.25, 30)).toBe(0)
    expect(daysLate('2026-03-28', '2026-03-30')).toBe(2) // przez zmianę czasu
    expect(daysLate('2026-10-24', '2026-10-26')).toBe(2)
    expect(daysLate('2024-02-28', '2024-03-01')).toBe(2) // 29.02
    expect(daysLate('2026-04-10', '2026-04-01')).toBe(0)
  })
  it('rekompensata poza granicami progów: 4999,99 → 40 EUR, 5000,01 → 70 EUR, 49 999,99 → 70 EUR, 50 000,01 → 100 EUR', () => {
    // Same granice 5000,00 i 50 000,00 – rozbieżność z art. 10 ust. 1 opisana w (decyzja właściciela)
    expect(compensationEur(4999.99)).toBe(40)
    expect(compensationEur(5000.01)).toBe(70)
    expect(compensationEur(49999.99)).toBe(70)
    expect(compensationEur(50000.01)).toBe(100)
  })
})

describe('zapłata częściowa (faktury zakupu z KSeF)', () => {
  it('częściowa, pełna, nadpłata (obcięta do brutto), zero; pozostało nigdy < 0', () => {
    expect(partialPayment(50, 123)).toEqual({ payment_status: 'partial', paid_amount: 50 })
    expect(partialPayment(123, 123)).toEqual({ payment_status: 'paid', paid_amount: 123 })
    expect(partialPayment(150, 123)).toEqual({ payment_status: 'paid', paid_amount: 123 })
    expect(partialPayment(0, 123)).toEqual({ payment_status: 'unpaid', paid_amount: null })
    expect(remaining(123, 150)).toBe(0)
    expect(remaining(123, 23.01)).toBe(99.99)
  })
})
