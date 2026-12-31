import { isModuleKey, moduleLabel } from '@/lib/modules'
import { DEFAULT_MODULE_PLANS } from '@/lib/modules/addons'
import {
  cleanModulePlan,
  MODULE_PLANS_KEY,
  PACKAGE_ONLY,
  planOverrides,
  resolveModulePlans,
  type ModulePlans,
} from '@/lib/modules/plans'
import { createServiceRoleClient } from '@/lib/supabase/server'

type Db = ReturnType<typeof createServiceRoleClient>

/** Podział modułów na pakiety. Błąd odczytu przerywa: opłata według nieaktualnego podziału jest gorsza niż brak odpowiedzi. */
export async function getModulePlans(db: Db = createServiceRoleClient()): Promise<ModulePlans> {
  const { data, error } = await db.from('system_settings').select('value').eq('key', MODULE_PLANS_KEY).maybeSingle()
  if (error) throw new Error(error.message)
  return resolveModulePlans(DEFAULT_MODULE_PLANS, data?.value ?? null)
}

/** Zapis zmienionych modułów (reszta zostaje, jak była). */
export async function saveModulePlans(changes: unknown): Promise<{ error: string } | { plans: ModulePlans }> {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length)
    return { error: 'Brak zmian do zapisu' }
  const db = createServiceRoleClient()
  const plans = await getModulePlans(db)
  for (const [key, raw] of Object.entries(changes)) {
    if (!isModuleKey(key) || PACKAGE_ONLY.includes(key)) return { error: 'Nie ma takiego modułu' }
    const plan = cleanModulePlan(raw)
    if (!plan) return { error: `${moduleLabel(key)}: błędne ustawienie` }
    plans[key] = plan
  }
  const { error } = await db.from('system_settings').upsert(
    {
      key: MODULE_PLANS_KEY,
      value: JSON.stringify(planOverrides(DEFAULT_MODULE_PLANS, plans)),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' },
  )
  return error ? { error: error.message } : { plans }
}
