import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * Dostęp do modułu Kadry: osoba musi należeć do firmy i mieć uprawnienie „hr”
 * (rola Kadry, Księgowa, Administrator, Właściciel albo zaznaczone ręcznie).
 */
export function requireHrAccess(companyId: string | null | undefined) {
  return requireCompanyAccess(companyId, { permission: 'hr', module: 'hr' })
}

/** To samo dla listy płac wskazanej po id: firma brana z bazy, nie z żądania. */
export async function requireHrAccessForPayroll(payrollListId: string | null | undefined) {
  if (!payrollListId) return { error: jsonError(400, 'Brak listy płac') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('payroll_lists').select('company_id').eq('id', payrollListId).maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono listy płac') }
  const res = await requireHrAccess(data.company_id as string)
  if (res.error) return res
  return { ...res, companyId: data.company_id as string }
}
