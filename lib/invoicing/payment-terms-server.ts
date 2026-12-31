import { createServiceRoleClient } from '@/lib/supabase/server'
import { ruleForBuyer, type PaymentRule } from './payment-terms'
import { allRows } from '@/lib/supabase/fetch-all'

export interface PaymentTermRow {
  contractor_key: string
  contractor_name: string | null
  rule: unknown
  note: string | null
  updated_at?: string | null
}

/** Zapisane terminy płatności kontrahentów firmy (pusta lista, gdy tabeli jeszcze nie ma). */
export async function loadPaymentTerms(companyId: string): Promise<PaymentTermRow[]> {
  const { data, error } = await allRows(
    createServiceRoleClient()
      .from('contractor_payment_terms')
      .select('contractor_key, contractor_name, rule, note, updated_at')
      .eq('company_id', companyId),
  )
  if (error) return []
  return (data ?? []) as PaymentTermRow[]
}

/** Reguła terminu płatności dla nabywcy faktury albo null (zwykłe „X dni”). */
export async function paymentRuleForBuyer(
  companyId: string,
  buyer: { nip?: string | null; tax_id?: string | null; name?: string | null },
): Promise<PaymentRule | null> {
  if (!buyer.nip && !buyer.tax_id && !buyer.name) return null
  const hit = ruleForBuyer(await loadPaymentTerms(companyId), buyer)
  return hit?.rule ?? null
}
