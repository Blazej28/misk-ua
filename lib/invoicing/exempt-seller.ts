import { createServiceRoleClient } from '@/lib/supabase/server'
import { getVatRate, isVatRateCode } from './vat'
import { isCorrectionKind } from './kinds'

/**
 * Firma zwolniona z VAT, a na fakturze jest podatek: wykazany VAT trzeba zapłacić (art. 108 ust. 1 ustawy o VAT),
 * więc wystawienie wymaga świadomego potwierdzenia. Korekty poprawiają wcześniejszą fakturę, proforma nie jest fakturą.
 */
export const EXEMPT_SELLER_ERROR =
  'Firma jest oznaczona jako zwolniona z VAT, a faktura ma podatek VAT. Wykazany podatek trzeba będzie zapłacić do urzędu. Wybierz stawkę „zw” albo potwierdź, że faktura ma mieć VAT.'

export function hasVatRate(items: { vat_rate?: unknown; is_before?: unknown }[] | null | undefined): boolean {
  return (items ?? []).some(i => {
    const code = String(i.vat_rate ?? '')
    return !i.is_before && isVatRateCode(code) && getVatRate(code).taxed
  })
}

export async function exemptSellerProblem(
  companyId: string,
  kind: unknown,
  items: { vat_rate?: unknown; is_before?: unknown }[] | null | undefined,
  confirmed: unknown,
): Promise<{ error: string; vat_confirmation: true } | null> {
  if (confirmed === true || isCorrectionKind(kind) || kind === 'PRO' || !hasVatRate(items)) return null
  const { data } = await createServiceRoleClient()
    .from('companies')
    .select('vat_payer')
    .eq('id', companyId)
    .maybeSingle()
  return data?.vat_payer === false ? { error: EXEMPT_SELLER_ERROR, vat_confirmation: true } : null
}
