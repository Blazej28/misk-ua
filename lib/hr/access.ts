import { createServiceRoleClient } from '@/lib/supabase/server'
import { jsonError, requireCompanyAccess } from '@/lib/auth/company-access'

/**
 * Dostęp do modułu Kadry: osoba musi należeć do firmy i mieć uprawnienie „hr”
 * (rola Kadry, Księgowa, Administrator, Właściciel albo zaznaczone ręcznie).
 * `write: true` w każdej trasie, która zmienia dane: rola „Tylko podgląd” i moduł Kadry „Tylko podgląd” nie zapisują
 * (pilnuje tego tests/bezp-hr-tylko-podglad.test.ts).
 */
export function requireHrAccess(companyId: string | null | undefined, opts: { write?: boolean } = {}) {
  return requireCompanyAccess(companyId, { permission: 'hr', module: 'hr', write: opts.write })
}

/** To samo dla listy płac wskazanej po id: firma brana z bazy, nie z żądania. */
export async function requireHrAccessForPayroll(
  payrollListId: string | null | undefined,
  opts: { write?: boolean } = {},
) {
  if (!payrollListId) return { error: jsonError(400, 'Brak listy płac') }
  const supabase = createServiceRoleClient()
  const { data } = await supabase.from('payroll_lists').select('company_id').eq('id', payrollListId).maybeSingle()
  if (!data) return { error: jsonError(404, 'Nie znaleziono listy płac') }
  const res = await requireHrAccess(data.company_id as string, opts)
  if (res.error) return res
  return { ...res, companyId: data.company_id as string }
}

/**
 * Czy wskazane rekordy Kadr (pracownik, umowa) należą do tej firmy – id z przeglądarki
 * nie mogą wskazywać danych innej firmy (przegląd 15.12, B-05/B-06).
 */
export async function hrRefsInCompany(
  companyId: string,
  refs: { employee_id?: unknown; contract_id?: unknown; worker_id?: unknown },
): Promise<boolean> {
  const supabase = createServiceRoleClient()
  const checks: [string, unknown][] = [
    ['employees', refs.employee_id],
    ['employment_contracts', refs.contract_id],
    ['attendance_workers', refs.worker_id],
  ]
  for (const [table, id] of checks) {
    if (id == null || id === '') continue
    if (typeof id !== 'string') return false
    const { data } = await supabase.from(table).select('id').eq('id', id).eq('company_id', companyId).maybeSingle()
    if (!data) return false
  }
  return true
}

/** Tylko te pola z formularza trafiają do bazy (bez autora, dat zatwierdzenia i firmy z przeglądarki). */
export function pickFields<K extends string>(raw: unknown, keys: readonly K[]): Partial<Record<K, unknown>> {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out: Partial<Record<K, unknown>> = {}
  for (const k of keys) if (k in src) out[k] = src[k]
  return out
}
