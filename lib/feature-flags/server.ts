import { createServiceRoleClient } from '@/lib/supabase/server'
import type { SessionUser } from '@/lib/session'
import {
  FEATURE_FLAGS_KEY,
  allFlagsOff,
  isFeatureFlag,
  parseFlagSettings,
  resolveFlags,
  type FeatureFlag,
  type FlagPrefs,
  type FlagStates,
} from './core'

type FlagSessionUser = Pick<SessionUser, 'id' | 'email' | 'role' | 'is_demo'>

/** Wszystkie flagi tej osoby. Gdy nie da się odczytać trybu globalnego, wszystko jest wyłączone (dotychczasowy widok). */
export async function featuresFor(user: FlagSessionUser): Promise<FlagStates> {
  const db = createServiceRoleClient()
  const [global, mine] = await Promise.all([
    db.from('system_settings').select('value').eq('key', FEATURE_FLAGS_KEY).maybeSingle(),
    db.from('user_feature_prefs').select('flag, enabled').eq('user_id', user.id),
  ])
  if (global.error) {
    console.error('[feature-flags] tryb globalny:', global.error.message)
    return allFlagsOff()
  }
  const prefs: FlagPrefs = {}
  for (const r of (mine.error ? [] : (mine.data ?? [])) as { flag: string; enabled: boolean }[])
    if (isFeatureFlag(r.flag)) prefs[r.flag] = r.enabled
  return resolveFlags(parseFlagSettings(global.data?.value ?? null), user, prefs)
}

/** Czy flaga jest włączona u tej osoby (trasy API, komponenty serwerowe). */
export async function featureOn(user: FlagSessionUser, flag: FeatureFlag): Promise<boolean> {
  return (await featuresFor(user))[flag].on
}
