import { createServiceRoleClient } from '@/lib/supabase/server'
import type { OfferCosting } from './costing'

/** Ustawienia kalkulacji firmy; null = kalkulacja w tej firmie nie jest włączona. */
export async function loadCostingSettings(companyId: string): Promise<OfferCosting | null> {
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('offer_costing_settings')
    .select('enabled, waste_pct, overhead_pct, profit_pct')
    .eq('company_id', companyId)
    .maybeSingle()
  if (error || !data || !data.enabled) return null
  return {
    waste_pct: Number(data.waste_pct),
    overhead_pct: Number(data.overhead_pct),
    profit_pct: Number(data.profit_pct),
    mode: 'cost',
  }
}
