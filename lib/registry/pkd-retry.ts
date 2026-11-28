import { createServiceRoleClient } from '@/lib/supabase/server'
import { refreshCompanyPkd } from '@/lib/registry/pkd'
import { ensureIndustryCategories } from '@/lib/invoicing/categories'

/**
 * Firmy z ostatnich 30 dni bez PKD (np. przy zakładaniu KRS miał przerwę techniczną): ponowne pobranie PKD
 * z rejestru, a po sukcesie kategorie faktur kosztowych dopasowane do branży. Wołane co godzinę (cron ksef-xml).
 */
export async function retryMissingPkd(max = 5): Promise<{ checked: number; fixed: number }> {
  const supabase = createServiceRoleClient()
  const { data } = await supabase
    .from('companies')
    .select('id')
    .is('pkd_main', null)
    .is('deleted_at', null)
    .not('nip', 'is', null)
    .gte('created_at', new Date(Date.now() - 30 * 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(max)
  let fixed = 0
  for (const c of data ?? []) {
    const r = await refreshCompanyPkd(c.id as string).catch(() => null)
    if (r?.saved) {
      fixed++
      await ensureIndustryCategories(c.id as string).catch(() => undefined)
    }
  }
  return { checked: (data ?? []).length, fixed }
}
