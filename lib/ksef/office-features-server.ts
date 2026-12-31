import { readChecked } from '@/lib/supabase/checked'
import { createServiceRoleClient } from '@/lib/supabase/server'
import {
  KSEF_OFFICE_FEATURES_KEY,
  combineKsefOfficeFeatures,
  parseKsefOfficeFeatures,
  type KsefOfficeFeatures,
} from './office-features'

type Db = ReturnType<typeof createServiceRoleClient>

/** Wyłączniki superadmina dla wszystkich (system_settings); przy błędzie bazy – domyślnie włączone. */
export async function getKsefOfficeFeatures(db: Db = createServiceRoleClient()): Promise<KsefOfficeFeatures> {
  const { data } = await readChecked(
    db.from('system_settings').select('value').eq('key', KSEF_OFFICE_FEATURES_KEY).maybeSingle(),
  )
  return parseKsefOfficeFeatures(data?.value ?? null)
}

/** Przełączniki księgowej (ksef_office_user_prefs, skrypt 423); bez wiersza albo przed migracją – wszystko włączone. */
export async function getMyKsefOfficeFeatures(db: Db, userId: string): Promise<KsefOfficeFeatures> {
  const { data, error } = await db.from('ksef_office_user_prefs').select('prefs').eq('user_id', userId).maybeSingle()
  return parseKsefOfficeFeatures(error ? null : (data?.prefs ?? null))
}

/** Co ta księgowa naprawdę widzi: włączone przez superadmina ORAZ u niej. */
export async function getEffectiveKsefOfficeFeatures(
  db: Db,
  userId: string,
): Promise<{ global: KsefOfficeFeatures; mine: KsefOfficeFeatures; effective: KsefOfficeFeatures }> {
  const [global, mine] = await Promise.all([getKsefOfficeFeatures(db), getMyKsefOfficeFeatures(db, userId)])
  return { global, mine, effective: combineKsefOfficeFeatures(global, mine) }
}
