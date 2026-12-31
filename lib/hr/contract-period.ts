import { APP_TIME_ZONE } from '@/lib/country'

/**
 * Okres umowy osoby z kartoteki: data zawarcia → początek pracy → ważna do.
 * Wspólne dla formularza i API.
 */

export type ContractPeriodInput = {
  contract_date?: string | null
  contract_start?: string | null
  contract_end?: string | null
}

export type ContractPeriodCheck = {
  /** Błąd blokujący zapis. */
  error: string | null
  /** Ostrzeżenia (zapis możliwy). */
  warnings: string[]
}

const d = (v: string | null | undefined) => (v ?? '').slice(0, 10)
export const plDate = (iso: string) => iso.split('-').reverse().join('.')

/** Dzisiejsza data RRRR-MM-DD w strefie Polski. */
export function todayWarsaw(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: APP_TIME_ZONE }).format(now)
}

export function checkContractPeriod(p: ContractPeriodInput, today = todayWarsaw()): ContractPeriodCheck {
  const signed = d(p.contract_date)
  const start = d(p.contract_start) || signed
  const end = d(p.contract_end)
  const warnings: string[] = []

  if (end && start && end < start) {
    return {
      error: `„Umowa ważna do” (${plDate(end)}) nie może być wcześniej niż początek pracy (${plDate(start)}).`,
      warnings,
    }
  }
  if (d(p.contract_start) && signed && d(p.contract_start) < signed) {
    warnings.push(`Początek pracy (${plDate(d(p.contract_start))}) jest przed datą zawarcia umowy (${plDate(signed)}).`)
  }
  if (end && end < today) {
    warnings.push(
      `Umowa jest już po terminie: skończyła się ${plDate(end)}. Jeśli trwa dalej, zmień „Umowa ważna do” albo zostaw puste (bezterminowo).`,
    )
  } else if (end && start && end === start) {
    warnings.push('Umowa trwa jeden dzień (początek i koniec to ta sama data). Sprawdź „Umowa ważna do”.')
  }
  return { error: null, warnings }
}
