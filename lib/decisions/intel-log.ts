import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Dziennik dostępu do Accounting Intelligence (migracja 407): kto i kiedy oglądał albo zmieniał wiedzę księgową,
 * statystyki i konflikty. Tylko dopisywanie. Błąd zapisu nie blokuje panelu, ale trafia do logów serwera.
 */
export async function logIntelAccess(
  sb: SupabaseClient,
  actor: string,
  action: string,
  target?: string | null,
): Promise<void> {
  const { error } = await sb
    .from('accounting_intel_access_log')
    .insert({ actor, action: action.slice(0, 100), target: target ? String(target).slice(0, 300) : null })
  if (error) console.error('[accounting-intel] dziennik dostępu:', error.message)
}
