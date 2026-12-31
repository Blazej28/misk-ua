import { createServiceRoleClient } from '@/lib/supabase/server'

/**
 * Sprzeciw wobec statystyk korzystania (art. 21 RODO, {t.consentLink} pkt 2). Po zgłoszeniu na adres kontaktowy
 * dopisujemy identyfikator użytkownika do system_settings → activity_opt_out (JSON: ["id1", "id2"]) i usuwamy jego
 * wiersze z user_activity_daily, user_action_daily i user_nav_daily.
 */
export const ACTIVITY_OPT_OUT_KEY = 'activity_opt_out'
const CACHE_MS = 60_000

let cache: { ids: Set<string>; until: number } | null = null

export function parseOptOut(value: string | null | undefined): Set<string> {
  try {
    const list: unknown = JSON.parse(value || '[]')
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Czy ta osoba nie chce statystyk. Gdy listy nie da się odczytać, też nie zapisujemy (bezpieczniej dla osoby). */
export async function activityOptedOut(userId: string): Promise<boolean> {
  if (!cache || cache.until < Date.now()) {
    const { data, error } = await createServiceRoleClient()
      .from('system_settings')
      .select('value')
      .eq('key', ACTIVITY_OPT_OUT_KEY)
      .maybeSingle()
    if (error) return true
    cache = { ids: parseOptOut(data?.value as string | null | undefined), until: Date.now() + CACHE_MS }
  }
  return cache.ids.has(userId)
}
