/**
 * Plany cenowe dla organizacji pozarządowych na uproszczonej ewidencji (decyzja właściciela 20.12.2026):
 * - „Organizacja Start” – 0 zł, gdy przychody za poprzedni rok nie przekroczyły 25 000 zł; 10 odczytów dokumentów
 *   miesięcznie w cenie,
 * - „Organizacja” – 179 zł netto rocznie (płatne co miesiąc po 14,92 zł); 50 odczytów dokumentów miesięcznie w cenie.
 * W obu planach pobieranie faktur z KSeF jest w cenie i część tokenów MiSKi jest w cenie; ponad limity obowiązuje
 * zwykły cennik wystawcy. Bez importów serwerowych.
 */
import { round2 } from '@/lib/utils'
import type { UsagePricing } from './pricing'
import type { UsageCounts } from './usage'

export type NgoPlanKey = 'start' | 'organizacja'

export interface NgoPlan {
  key: NgoPlanKey
  name: string
  /** abonament netto za miesiąc */
  subscription_price: number
  /** odczyty dokumentów (faktury kosztowe i paragony z OCR) w cenie, miesięcznie */
  free_cost_invoices: number
  /** tokeny AI w cenie, miesięcznie */
  free_ai_tokens: number
}

/** Próg przychodów za poprzedni rok dla planu darmowego. */
export const NGO_START_LIMIT = 25_000
/** Cena roczna planu „Organizacja” (netto). */
export const NGO_YEAR_PRICE = 179

export const NGO_PLANS: Record<NgoPlanKey, NgoPlan> = {
  start: {
    key: 'start',
    name: 'Plan Organizacja Start',
    subscription_price: 0,
    free_cost_invoices: 10,
    free_ai_tokens: 100_000,
  },
  organizacja: {
    key: 'organizacja',
    name: `Plan Organizacja (${NGO_YEAR_PRICE} zł rocznie)`,
    subscription_price: round2(NGO_YEAR_PRICE / 12),
    free_cost_invoices: 50,
    free_ai_tokens: 300_000,
  },
}

/** Plan dla firmy: tylko organizacja na uproszczonej ewidencji; bez danych o przychodach – plan darmowy. */
export function ngoPlanFor(
  company: { legal_form?: string | null; accounting_records?: string | null } | null | undefined,
  prevYearRevenue: number | null,
): NgoPlan | null {
  if (!company || company.accounting_records !== 'uepik') return null
  return (prevYearRevenue ?? 0) <= NGO_START_LIMIT ? NGO_PLANS.start : NGO_PLANS.organizacja
}

/** Zużycie i cennik po uwzględnieniu planu (limity w cenie odjęte od ilości, abonament i KSeF z planu). */
export function applyNgoPlan(
  usage: UsageCounts,
  pricing: UsagePricing,
  plan: NgoPlan | null,
): { usage: UsageCounts; pricing: UsagePricing } {
  if (!plan) return { usage, pricing }
  const ai = Math.max(0, usage.ai_tokens - plan.free_ai_tokens)
  const share = usage.ai_tokens > 0 ? ai / usage.ai_tokens : 0
  return {
    usage: {
      ...usage,
      cost_invoices: Math.max(0, usage.cost_invoices - plan.free_cost_invoices),
      ai_tokens: ai,
      ai_input_tokens: Math.round(usage.ai_input_tokens * share),
      ai_output_tokens: Math.round(usage.ai_output_tokens * share),
    },
    pricing: { ...pricing, subscription_price: plan.subscription_price, ksef_invoice_price: 0 },
  }
}
