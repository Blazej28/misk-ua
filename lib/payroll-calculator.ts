import { SalaryCalculationRequest, SalaryCalculationResult, PayrollSettings } from './types'
import { round2, roundWhole } from '@/lib/utils'

/**
 * Kalkulator wynagrodzeń (miesięcznie) wg przepisów na 2026 r.
 *
 * Umowa o pracę:
 * - składki pracownika: emerytalna 9,76%, rentowa 1,5%, chorobowa 2,45% (razem 13,71%),
 * - zdrowotna 9% od (brutto − składki społeczne), nie odlicza się od podatku,
 * - koszty uzyskania przychodu 250 zł (300 zł dojazd), kwota zmniejszająca 300 zł miesięcznie (PIT-2),
 * - zaliczka 12% (32% powyżej 120 000 zł rocznie – kalkulator miesięczny liczy 12%),
 *   podstawa i zaliczka zaokrąglone do pełnych złotych,
 * - pracodawca: emerytalna 9,76%, rentowa 6,5%, wypadkowa 1,67%, FP 2,45% (gdy podstawa ≥ minimalne
 *   wynagrodzenie 4806 zł), FGŚP 0,10%; PPK pracodawcy 1,5% doliczane do przychodu pracownika.
 * Umowa zlecenie: składki jak wyżej (chorobowa dobrowolna – opcja `sickness`), koszty 20%, kwota zmniejszająca
 *   300 zł, gdy złożono PIT-2; do 200 zł brutto podatek zryczałtowany 12% od przychodu.
 * Umowa o dzieło: koszty 20%, zaliczka 12%, kwota zmniejszająca z PIT-2; do 200 zł podatek zryczałtowany 12%.
 * PIT-2 (opcja `pit2`, domyślnie tak) i ulga dla młodych przy umowie o pracę (`youth_relief`) – tak samo jak
 * silnik list płac (lib/hr/payroll-engine.ts), żeby kalkulator i lista płac dawały te same kwoty.
 * Student/uczeń do 26 lat na zleceniu: bez składek i bez PIT (ulga dla młodych, limit 85 528 zł rocznie).
 */
export const PAYROLL_DEFAULTS_2026: Omit<PayrollSettings, 'id' | 'company_id' | 'created_at' | 'updated_at'> = {
  year: 2026,
  zus_pension_employee: 9.76,
  zus_pension_employer: 9.76,
  zus_disability_employee: 1.5,
  zus_disability_employer: 6.5,
  zus_sickness_employee: 2.45,
  // Fundusz Pracy (płaci pracodawca); pracownik nie płaci składki na FP
  zus_unemployment_employee: 0,
  zus_unemployment_employer: 2.45,
  zus_accident_employer: 1.67,
  ppk_employee_rate: 2,
  ppk_employer_rate: 1.5,
  pit_annual_threshold: 120_000,
  pit_basic_rate: 12,
  pit_high_rate: 32,
  pfron_threshold: 8788,
}

const MIN_WAGE_2026 = 4806
const FGSP_RATE = 0.1
const MONTHLY_COSTS = { standard: 250, elevated: 300 }
const MONTHLY_TAX_REDUCTION = 300
const ANNUAL_TAX_REDUCTION = 3600
const FLAT_TAX_LIMIT = 200

const r0 = roundWhole
const pct = (base: number, rate: number) => round2((base * rate) / 100)

export function calculateSalary(
  request: SalaryCalculationRequest & {
    elevated_costs?: boolean
    ppk?: boolean
    /** Złożony PIT-2 (kwota zmniejszająca 300 zł); domyślnie tak. */
    pit2?: boolean
    /** Zlecenie: dobrowolna chorobowa; domyślnie tak. */
    sickness?: boolean
    /** Umowa o pracę: ulga dla młodych do 26 lat (przychód zwolniony z PIT do limitu rocznego). */
    youth_relief?: boolean
  },
  settings: Partial<PayrollSettings> = {},
): SalaryCalculationResult {
  const c = { ...PAYROLL_DEFAULTS_2026, ...settings }
  const breakdown: { description: string; amount: number }[] = []
  const gross = round2(request.gross_salary + (request.bonuses || 0) + (request.other_earnings || 0))
  const ppkOn = request.ppk !== false
  const pit2 = request.pit2 !== false
  const reduction = pit2 ? MONTHLY_TAX_REDUCTION : 0

  let zus_employee = 0
  let zus_employer = 0
  let zus_ppk = 0
  let pit_tax = 0
  let health_insurance = 0
  let costs_amount = 0

  const employeeSocial = (base: number, sickness: boolean) =>
    round2(
      pct(base, c.zus_pension_employee) +
        pct(base, c.zus_disability_employee) +
        (sickness ? pct(base, c.zus_sickness_employee) : 0),
    )
  const employerSocial = (base: number) =>
    round2(
      pct(base, c.zus_pension_employer) +
        pct(base, c.zus_disability_employer) +
        pct(base, c.zus_accident_employer) +
        (base >= MIN_WAGE_2026 ? pct(base, c.zus_unemployment_employer) : 0) +
        pct(base, FGSP_RATE),
    )

  if (request.contract_type === 'employment_contract') {
    zus_employee = employeeSocial(gross, true)
    breakdown.push({
      description: 'ZUS pracownik (emerytalna 9,76%, rentowa 1,5%, chorobowa 2,45%)',
      amount: -zus_employee,
    })

    health_insurance = pct(gross - zus_employee, 9)
    breakdown.push({
      description: 'Składka zdrowotna 9% (od brutto po składkach społecznych)',
      amount: -health_insurance,
    })

    costs_amount = request.elevated_costs ? MONTHLY_COSTS.elevated : MONTHLY_COSTS.standard
    const ppkEmployer = ppkOn ? pct(gross, c.ppk_employer_rate) : 0
    if (request.youth_relief) {
      costs_amount = 0
      breakdown.push({ description: 'Ulga dla młodych (do 26 lat) – przychód zwolniony z PIT', amount: 0 })
    } else {
      const base = Math.max(0, r0(gross + ppkEmployer - zus_employee - costs_amount))
      pit_tax = Math.max(0, r0((base * c.pit_basic_rate) / 100 - reduction))
      breakdown.push({
        description: `Zaliczka PIT ${c.pit_basic_rate}% od ${base} грн${pit2 ? ` minus ${reduction} грн (PIT-2)` : ''} (koszty ${costs_amount} грн)`,
        amount: -pit_tax,
      })
    }

    if (ppkOn) {
      zus_ppk = pct(gross, c.ppk_employee_rate)
      breakdown.push({ description: `PPK pracownik (${c.ppk_employee_rate}%)`, amount: -zus_ppk })
    }

    zus_employer = round2(employerSocial(gross) + ppkEmployer)
    breakdown.push({
      description: 'Koszt pracodawcy: ZUS (emerytalna, rentowa 6,5%, wypadkowa, FP, FGŚP) i PPK',
      amount: -zus_employer,
    })
  } else if (request.contract_type === 'civil_law') {
    breakdown.push({ description: `Stawka umowy zlecenia: ${gross} PLN`, amount: gross })
    const t = request.civil_law_type ?? 'full_zus'

    if (t === 'student') {
      breakdown.push({
        description: 'Student/uczeń do 26 lat: bez składek ZUS i bez PIT (ulga dla młodych)',
        amount: 0,
      })
    } else {
      if (t === 'full_zus') {
        const sickness = request.sickness !== false
        zus_employee = employeeSocial(gross, sickness)
        breakdown.push({
          description: `ZUS zleceniobiorcy (emerytalna, rentowa${sickness ? ', chorobowa dobrowolna' : ''})`,
          amount: -zus_employee,
        })
        zus_employer = employerSocial(gross)
        breakdown.push({
          description: 'Koszt zleceniodawcy: ZUS (emerytalna, rentowa, wypadkowa, FP, FGŚP)',
          amount: -zus_employer,
        })
      }
      if (t === 'full_zus' || t === 'healthcare_only' || t === 'pensioner') {
        health_insurance = pct(gross - zus_employee, 9)
        breakdown.push({ description: 'Składka zdrowotna 9%', amount: -health_insurance })
      }
      if (gross <= FLAT_TAX_LIMIT) {
        pit_tax = r0((gross * c.pit_basic_rate) / 100)
        breakdown.push({
          description: `Podatek zryczałtowany ${c.pit_basic_rate}% (umowa do ${FLAT_TAX_LIMIT} грн)`,
          amount: -pit_tax,
        })
      } else {
        costs_amount = round2((gross - zus_employee) * 0.2)
        const base = Math.max(0, r0(gross - zus_employee - costs_amount))
        pit_tax = Math.max(0, r0((base * c.pit_basic_rate) / 100 - reduction))
        breakdown.push({
          description: `Zaliczka PIT ${c.pit_basic_rate}% od ${base} грн (koszty 20%: ${costs_amount} грн${pit2 ? `, PIT-2: −${reduction} грн` : ''})`,
          amount: -pit_tax,
        })
      }
    }
  } else if (request.contract_type === 'task_order') {
    if (gross <= FLAT_TAX_LIMIT) {
      pit_tax = r0((gross * c.pit_basic_rate) / 100)
      breakdown.push({
        description: `Podatek zryczałtowany ${c.pit_basic_rate}% (umowa do ${FLAT_TAX_LIMIT} грн)`,
        amount: -pit_tax,
      })
    } else {
      costs_amount = round2(gross * 0.2)
      breakdown.push({ description: 'Koszty uzyskania przychodu 20%', amount: costs_amount })
      const base = Math.max(0, r0(gross - costs_amount))
      pit_tax = Math.max(0, r0((base * c.pit_basic_rate) / 100 - reduction))
      breakdown.push({
        description: `Zaliczka PIT ${c.pit_basic_rate}% od ${base} грн${pit2 ? ` (PIT-2: −${reduction} грн)` : ''}`,
        amount: -pit_tax,
      })
    }
  } else if (request.contract_type === 'b2b') {
    breakdown.push({ description: 'Umowa B2B - informacyjnie (brak obliczeń)', amount: gross })
  }

  const other_deductions = request.other_deductions || 0
  if (other_deductions > 0) {
    breakdown.push({ description: 'Pozostałe potrącenia', amount: -other_deductions })
  }

  const total_deductions = round2(zus_employee + health_insurance + pit_tax + zus_ppk + other_deductions)

  return {
    gross_salary: gross,
    zus_employee: round2(zus_employee),
    zus_employer: round2(zus_employer),
    zus_ppk: round2(zus_ppk),
    pit_tax: round2(pit_tax),
    health_insurance: round2(health_insurance),
    total_deductions,
    net_salary: round2(gross - total_deductions),
    costs_amount: round2(costs_amount),
    breakdown,
  }
}

/** Roczny podatek wg skali: 12% do progu, 32% nadwyżki, minus kwota zmniejszająca 3600 zł. */
export function calculateAnnualPit(taxBaseAnnual: number, settings: Partial<PayrollSettings> = {}): number {
  const c = { ...PAYROLL_DEFAULTS_2026, ...settings }
  if (taxBaseAnnual <= 0) return 0
  const tax =
    taxBaseAnnual <= c.pit_annual_threshold
      ? (taxBaseAnnual * c.pit_basic_rate) / 100 - ANNUAL_TAX_REDUCTION
      : (c.pit_annual_threshold * c.pit_basic_rate) / 100 -
        ANNUAL_TAX_REDUCTION +
        ((taxBaseAnnual - c.pit_annual_threshold) * c.pit_high_rate) / 100
  return Math.max(0, r0(tax))
}
