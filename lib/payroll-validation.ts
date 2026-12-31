import { PayrollEntry, PayrollList, PayrollAiValidation } from './types'

export interface ValidationCheck {
  type: PayrollAiValidation['validation_type']
  severity: 'info' | 'warning' | 'error'
  message: string
  suggestedAction?: string
}

/**
 * Perform 8 AI validation checks on payroll entries for anomalies
 */
export function validatePayrollEntry(
  entry: PayrollEntry,
  previousEntries?: PayrollEntry[],
  companyThreshold: number = 15000,
): ValidationCheck[] {
  const checks: ValidationCheck[] = []

  // 1. Salary increase anomaly
  if (previousEntries && previousEntries.length > 0) {
    const lastEntry = previousEntries[previousEntries.length - 1]
    const increase = ((entry.gross_salary - lastEntry.gross_salary) / lastEntry.gross_salary) * 100

    if (increase > 30) {
      checks.push({
        type: 'salary_increase',
        severity: 'warning',
        message: `Znaczący wzrost wynagrodzenia: ${increase.toFixed(1)}% (poprzednio: ${lastEntry.gross_salary} PLN)`,
        suggestedAction:
          'Sprawdź, czy zmiana wynagrodze​nia jest uzasadniona (podwyżka, dodatek, praca w nadgodzinach)',
      })
    }
  }

  // 2. Unexpected deduction
  const totalDeductions = entry.zus_employee + entry.pit_tax + entry.health_insurance + entry.zus_ppk
  const deductionRatio = (totalDeductions / entry.gross_salary) * 100

  if (deductionRatio > 60) {
    checks.push({
      type: 'unexpected_deduction',
      severity: 'warning',
      message: `Wysokie potrącenia: ${deductionRatio.toFixed(1)}% od wynagrodzenia brutto`,
      suggestedAction: 'Sprawdź, czy wszystkie składki są prawidłowo obliczone',
    })
  }

  // 3. Missing ZUS contributions for employment contract
  if (entry.contract_type === 'employment_contract' && entry.zus_employee === 0) {
    checks.push({
      type: 'missing_contributions',
      severity: 'error',
      message: 'Dla umowy o pracę brakuje składek ZUS',
      suggestedAction: 'Dodaj składki ZUS dla pracownika',
    })
  }

  // 4. Incomplete data
  if (!entry.employee_id || !entry.payroll_list_id || entry.gross_salary <= 0) {
    checks.push({
      type: 'incomplete_data',
      severity: 'error',
      message: 'Niekompletne dane w wpisie wynagrodze​nia',
      suggestedAction: 'Uzupełnij wszystkie wymagane pola',
    })
  }

  // 5. Contract type mismatch
  if (entry.contract_type === 'civil_law' && !entry.civil_law_type) {
    checks.push({
      type: 'contract_mismatch',
      severity: 'error',
      message: 'Dla umowy zlecenia wymagane jest określenie typu',
      suggestedAction: 'Wybierz typ umowy zlecenia (pełne ZUS, tylko ubezpieczenie zdrowotne, itp.)',
    })
  }

  // 6. Calculation error (net > gross or net < 0)
  if (entry.net_salary > entry.gross_salary) {
    checks.push({
      type: 'calculation_error',
      severity: 'error',
      message: 'Wynagrodzenie netto nie może być wyższe niż brutto',
      suggestedAction: 'Sprawdź obliczenia',
    })
  }

  if (entry.net_salary < 0) {
    checks.push({
      type: 'calculation_error',
      severity: 'error',
      message: 'Wynagrodzenie netto jest ujemne',
      suggestedAction: 'Sprawdź, czy potrącenia nie są zbyt wysokie',
    })
  }

  // 7. Duplicate entry detection (same employee, same period)
  // This would require previousEntries data with multiple entries for same period
  // Check if this employee already exists in the same payroll list
  if (previousEntries && previousEntries.some(pe => pe.employee_id === entry.employee_id)) {
    checks.push({
      type: 'duplicate_entry',
      severity: 'warning',
      message: `Pracownik ${entry.employee_id} już istnieje na tej liście`,
      suggestedAction: 'Sprawdź, czy to nie jest duplikat',
    })
  }

  // 8. Threshold exceeded (e.g., gross salary exceeds reasonable threshold)
  if (entry.gross_salary > companyThreshold) {
    checks.push({
      type: 'threshold_exceeded',
      severity: 'info',
      message: `Wynagrodzenie brutto (${entry.gross_salary} PLN) przekracza standardowy próg (${companyThreshold} PLN)`,
      suggestedAction: 'Zwróć uwagę na niezwykle wysokie wynagrodzenie',
    })
  }

  return checks
}

/**
 * Validate entire payroll list
 */
export function validatePayrollList(payroll: PayrollList, entries: PayrollEntry[]): ValidationCheck[] {
  const checks: ValidationCheck[] = []

  if (entries.length === 0) {
    checks.push({
      type: 'incomplete_data',
      severity: 'error',
      message: 'Lista wynagrodzeń nie zawiera żadnych wpisów',
      suggestedAction: 'Dodaj pracowników do listy',
    })
    return checks
  }

  // Validate totals
  const calculatedGross = entries.reduce((sum, e) => sum + e.gross_salary, 0)
  const calculatedNet = entries.reduce((sum, e) => sum + e.net_salary, 0)

  if (Math.abs(calculatedGross - payroll.total_gross) > 0.01) {
    checks.push({
      type: 'calculation_error',
      severity: 'warning',
      message: `Suma brutto nie zgadza się: obliczona ${calculatedGross} PLN, list wskazuje ${payroll.total_gross} PLN`,
      suggestedAction: 'Przeoblicz totale listy',
    })
  }

  if (Math.abs(calculatedNet - payroll.total_net) > 0.01) {
    checks.push({
      type: 'calculation_error',
      severity: 'warning',
      message: `Suma netto nie zgadza się: obliczona ${calculatedNet} PLN, list wskazuje ${payroll.total_net} PLN`,
      suggestedAction: 'Przeoblicz totale listy',
    })
  }

  return checks
}

/**
 * Generate AI summary of validation results
 */
export function generateValidationSummary(checks: ValidationCheck[]): string {
  if (checks.length === 0) {
    return '✓ Wszystkie sprawdzenia pomyślne. Payroll gotów do dalszych procesów.'
  }

  const errors = checks.filter(c => c.severity === 'error')
  const warnings = checks.filter(c => c.severity === 'warning')
  const infos = checks.filter(c => c.severity === 'info')

  let summary = ''
  if (errors.length > 0) {
    summary += `⚠️ ${errors.length} błęd(ów) - wymagana korekta.\n`
  }
  if (warnings.length > 0) {
    summary += `⚡ ${warnings.length} ostrzeżenie(ń) - zalecana weryfikacja.\n`
  }
  if (infos.length > 0) {
    summary += `ℹ️ ${infos.length} informacja(cji) - tylko do wiadomości.\n`
  }

  return summary.trim()
}
