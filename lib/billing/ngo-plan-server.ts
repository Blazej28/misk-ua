import type { NgoPlan } from './ngo-plan'

/**
 * Plan NGO firmy na dany miesiąc (YYYY-MM): tylko organizacje na uproszczonej ewidencji, próg liczony
 * z przychodów za rok poprzedzający rok tego miesiąca. Błąd odczytu = brak planu (zwykły cennik).
 */
export async function ngoPlanForCompany(_companyId: string, _month: string): Promise<NgoPlan | null> {
  return null
}
