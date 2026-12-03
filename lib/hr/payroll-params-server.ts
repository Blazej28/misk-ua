import type { SupabaseClient } from '@supabase/supabase-js'
import { defaultPayrollParams, mergePayrollParams, type PayrollParams } from './payroll-params'

/** Parametry płacowe roku: domyślne z przepisów + zmiany zapisane przez administratora. */
export async function loadPayrollParams(
  supabase: SupabaseClient,
  year: number,
): Promise<{ params: PayrollParams; exact: boolean; overrides: Record<string, number>; updatedAt: string | null }> {
  const { params, exact } = defaultPayrollParams(year)
  const { data, error } = await supabase.from('legal_params').select('values, updated_at').eq('kind', 'payroll').eq('year', year).maybeSingle()
  if (error || !data) return { params, exact, overrides: {}, updatedAt: null }
  const overrides = (data.values ?? {}) as Record<string, number>
  return { params: mergePayrollParams(params, overrides), exact: exact || Object.keys(overrides).length > 0, overrides, updatedAt: (data.updated_at as string) ?? null }
}
