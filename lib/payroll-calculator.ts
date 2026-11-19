import { SalaryCalculationRequest, SalaryCalculationResult, PayrollSettings } from './types'

// Default 2026 ZUS rates
const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = {
  id: '',
  company_id: '',
  year: 2026,
  zus_pension_employee: 9.76,
  zus_pension_employer: 9.76,
  zus_disability_employee: 1.5,
  zus_disability_employer: 6.68,
  zus_sickness_employee: 2.45,
  zus_unemployment_employee: 2.45,
  zus_unemployment_employer: 6.2,
  zus_accident_employer: 0.67,
  ppk_employee_rate: 2,
  ppk_employer_rate: 1.5,
  pit_annual_threshold: 85528,
  pit_basic_rate: 17,
  pit_high_rate: 32,
  pfron_threshold: 8788,
  created_at: '',
  updated_at: '',
}

export function calculateSalary(
  request: SalaryCalculationRequest,
  settings: Partial<PayrollSettings> = {}
): SalaryCalculationResult {
  const config = { ...DEFAULT_PAYROLL_SETTINGS, ...settings }
  const breakdown: { description: string; amount: number }[] = []

  let zus_employee = 0
  let zus_employer = 0
  let zus_ppk = 0
  let pit_tax = 0
  let health_insurance = 0
  let total_deductions = 0
  let net_salary = 0
  let costs_amount = 0

  const gross = request.gross_salary + (request.bonuses || 0) + (request.other_earnings || 0)

  // ==================== UMOWA O PRACĘ (Employment Contract) ====================
  if (request.contract_type === 'employment_contract') {
    // Employee ZUS
    zus_employee = Math.round(gross * (config.zus_pension_employee + config.zus_disability_employee + config.zus_sickness_employee + config.zus_unemployment_employee) / 100 * 100) / 100
    breakdown.push({ description: 'ZUS pracownik (część emerytalna, rentowa, chorobowa, wypadkowa)', amount: -zus_employee })

    // Health Insurance (7.75% of base salary, not from ZUS base)
    health_insurance = Math.round(gross * 7.75 / 100 * 100) / 100
    breakdown.push({ description: 'Ubezpieczenie zdrowotne', amount: -health_insurance })

    // PIT calculation (linear tax 17% or progressive)
    // Simplified: 17% linear
    const pit_base = gross - zus_employee
    pit_tax = Math.round(pit_base * config.pit_basic_rate / 100 * 100) / 100
    breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })

    // Employer ZUS
    zus_employer = Math.round(gross * (config.zus_pension_employer + config.zus_disability_employer + config.zus_unemployment_employer + config.zus_accident_employer) / 100 * 100) / 100
    breakdown.push({ description: 'ZUS pracodawca', amount: -zus_employer })

    // PPK
    zus_ppk = Math.round(gross * config.ppk_employee_rate / 100 * 100) / 100
    breakdown.push({ description: `PPK pracownik (${config.ppk_employee_rate}%)`, amount: -zus_ppk })

    net_salary = Math.round((gross - zus_employee - health_insurance - pit_tax - zus_ppk) * 100) / 100
  }
  // ==================== UMOWA ZLECENIE (Civil Law) ====================
  else if (request.contract_type === 'civil_law') {
    breakdown.push({ description: `Stawka umowy zlecenia: ${gross} PLN`, amount: gross })

    if (request.civil_law_type === 'full_zus') {
      // Full ZUS contributions
      zus_employee = Math.round(gross * (config.zus_pension_employee + config.zus_disability_employee + config.zus_sickness_employee + config.zus_unemployment_employee) / 100 * 100) / 100
      breakdown.push({ description: 'ZUS (pełne)', amount: -zus_employee })

      health_insurance = Math.round(gross * 7.75 / 100 * 100) / 100
      breakdown.push({ description: 'Ubezpieczenie zdrowotne', amount: -health_insurance })

      pit_tax = Math.round((gross - zus_employee) * config.pit_basic_rate / 100 * 100) / 100
      breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })

      zus_employer = Math.round(gross * (config.zus_pension_employer + config.zus_unemployment_employer + config.zus_accident_employer) / 100 * 100) / 100
    } else if (request.civil_law_type === 'healthcare_only') {
      // Healthcare insurance only
      health_insurance = Math.round(gross * 7.75 / 100 * 100) / 100
      breakdown.push({ description: 'Ubezpieczenie zdrowotne', amount: -health_insurance })

      pit_tax = Math.round(gross * config.pit_basic_rate / 100 * 100) / 100
      breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })
    } else if (request.civil_law_type === 'student') {
      // Student exemption - only PIT
      pit_tax = Math.round(gross * config.pit_basic_rate / 100 * 100) / 100
      breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })
    } else if (request.civil_law_type === 'pensioner') {
      // Pensioner - healthcare only
      health_insurance = Math.round(gross * 7.75 / 100 * 100) / 100
      breakdown.push({ description: 'Ubezpieczenie zdrowotne', amount: -health_insurance })

      pit_tax = Math.round(gross * config.pit_basic_rate / 100 * 100) / 100
      breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })
    } else if (request.civil_law_type === 'no_contributions') {
      // No contributions
      pit_tax = Math.round(gross * config.pit_basic_rate / 100 * 100) / 100
      breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })
    }

    net_salary = Math.round((gross - zus_employee - health_insurance - pit_tax - zus_ppk) * 100) / 100
  }
  // ==================== UMOWA O DZIEŁO (Task Order) ====================
  else if (request.contract_type === 'task_order') {
    costs_amount = request.gross_salary // Costs = gross amount
    breakdown.push({ description: 'Koszty uzyskania przychodu (umowa o dzieło)', amount: costs_amount })

    const taxable_income = gross - costs_amount
    breakdown.push({ description: `Dochód podlegający opodatkowianiu`, amount: taxable_income })

    pit_tax = Math.round(taxable_income * config.pit_basic_rate / 100 * 100) / 100
    breakdown.push({ description: `PIT (${config.pit_basic_rate}%)`, amount: -pit_tax })

    net_salary = Math.round((taxable_income - pit_tax) * 100) / 100
  }
  // ==================== B2B ====================
  else if (request.contract_type === 'b2b') {
    breakdown.push({ description: 'Umowa B2B - informacyjnie (brak obliczeń)', amount: gross })
    net_salary = gross
  }

  const other_deductions = request.other_deductions || 0
  if (other_deductions > 0) {
    breakdown.push({ description: 'Pozostałe potrącenia', amount: -other_deductions })
  }

  total_deductions = zus_employee + health_insurance + pit_tax + zus_ppk + other_deductions
  const final_net = Math.round((gross - total_deductions) * 100) / 100

  return {
    gross_salary: gross,
    zus_employee: Math.round(zus_employee * 100) / 100,
    zus_employer: Math.round(zus_employer * 100) / 100,
    zus_ppk: Math.round(zus_ppk * 100) / 100,
    pit_tax: Math.round(pit_tax * 100) / 100,
    health_insurance: Math.round(health_insurance * 100) / 100,
    total_deductions: Math.round(total_deductions * 100) / 100,
    net_salary: final_net,
    costs_amount: Math.round(costs_amount * 100) / 100,
    breakdown,
  }
}

// Calculate monthly net salary for annual threshold calculations
export function calculateAnnualPit(gross_annual: number, settings: Partial<PayrollSettings> = {}): number {
  const config = { ...DEFAULT_PAYROLL_SETTINGS, ...settings }
  
  if (gross_annual <= config.pit_annual_threshold) {
    return Math.round(gross_annual * config.pit_basic_rate / 100 * 100) / 100
  } else {
    const basic_tax = Math.round(config.pit_annual_threshold * config.pit_basic_rate / 100 * 100) / 100
    const excess = gross_annual - config.pit_annual_threshold
    const excess_tax = Math.round(excess * config.pit_high_rate / 100 * 100) / 100
    return basic_tax + excess_tax
  }
}
