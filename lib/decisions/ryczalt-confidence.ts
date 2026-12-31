import { legalRule, ruleStatus } from '@/lib/legal/rules'
import { calibrateConfidence, type Calibration, type CalibrationInput } from './calibration'

export const RYCZ_SAME_DAY_RULE = 'RYCZ-JEDNOCZESNE-PROPORCJA'

/**
 * Pewność propozycji „przychody z tego samego dnia ponad próg” (ryczałt od 2027 r.): kolejności wpłat nie znamy
 * (dane niepełne), a przepis i stanowisko MF nie rozstrzygają przychodów jednoczesnych (wymaga interpretacji).
 */
export function ryczaltSameDayConfidence(
  history: CalibrationInput['history'],
  today: string,
  amountAtRisk?: number | null,
): Calibration {
  const rule = legalRule(RYCZ_SAME_DAY_RULE)
  return calibrateConfidence({
    ruleStatus: ruleStatus(RYCZ_SAME_DAY_RULE),
    checkedAt: rule?.checkedAt ?? null,
    today,
    dataCompleteness: 0.5,
    ruleClarity: 0.3,
    history,
    law: { effectiveFrom: rule?.effectiveFrom ?? null, nextChange: rule?.effectiveTo ?? null },
    amountAtRisk: amountAtRisk ?? null,
  })
}
