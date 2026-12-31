import type { SupabaseClient } from '@supabase/supabase-js'
import { defaultPayrollParams, mergePayrollParams, type PayrollParams } from './payroll-params'

/** Parametry płacowe roku: domyślne z przepisów + zmiany zapisane przez administratora. */
export async function loadPayrollParams(
  supabase: SupabaseClient,
  year: number,
): Promise<{
  params: PayrollParams
  exact: boolean
  overrides: Record<string, number>
  updatedAt: string | null
  /** Błąd odczytu nadpisań (wtedy params to wartości domyślne z kodu) */
  readError?: string
}> {
  const { params, exact } = defaultPayrollParams(year)
  const { data, error } = await supabase
    .from('legal_params')
    .select('values, updated_at')
    .eq('kind', 'payroll')
    .eq('year', year)
    .maybeSingle()
  if (error && !/does not exist|schema cache/i.test(error.message))
    return { params, exact, overrides: {}, updatedAt: null, readError: error.message }
  if (error || !data) return { params, exact, overrides: {}, updatedAt: null }
  const overrides = (data.values ?? {}) as Record<string, number>
  return {
    params: mergePayrollParams(params, overrides),
    exact: exact || Object.keys(overrides).length > 0,
    overrides,
    updatedAt: (data.updated_at as string) ?? null,
  }
}
