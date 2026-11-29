import type { SupabaseClient } from '@supabase/supabase-js'

/** Auto, środek trwały i plik umowy muszą należeć do tej samej firmy co umowa — obce identyfikatory są zerowane. */
export async function keepOwnRefs(supabase: SupabaseClient, companyId: string, fields: Record<string, unknown>) {
  const checks: [string, string][] = [
    ['vehicle_id', 'vehicles'],
    ['fixed_asset_id', 'fixed_assets'],
    ['document_id', 'documents'],
  ]
  for (const [col, table] of checks) {
    const id = fields[col]
    if (typeof id !== 'string') continue
    const { data } = await supabase.from(table).select('id').eq('id', id).eq('company_id', companyId).maybeSingle()
    if (!data) fields[col] = null
  }
}
