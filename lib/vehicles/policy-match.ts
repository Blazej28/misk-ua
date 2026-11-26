import { createServiceRoleClient } from '@/lib/supabase/server'
import { matchPolicyVehicle, resolvePolicyVehicleId, type MatchVehicle, type PolicyForMatch, type PolicyVehicleMatch } from './policy-vehicle'

/** Auta firmy do dopasowania polis (z zarchiwizowanymi, żeby stare polisy sprzedanych aut nie traciły przypisania). */
export async function companyVehiclesForMatch(companyId: string): Promise<MatchVehicle[]> {
  const { data } = await createServiceRoleClient()
    .from('vehicles')
    .select('id, registration, vin, make, model, archived_at')
    .eq('company_id', companyId)
  return (data ?? []) as MatchVehicle[]
}

/**
 * Auto dla polisy: wynika z numeru rejestracyjnego / VIN w polisie.
 * `requested` (wybór użytkownika) jest brany pod uwagę tylko, gdy polisa nie ma danych auta albo pasuje do kilku aut.
 */
export async function policyVehicleFor(
  companyId: string,
  policy: PolicyForMatch,
  requested?: unknown,
  vehicles?: MatchVehicle[],
): Promise<{ vehicleId: string | null; match: PolicyVehicleMatch; error?: string }> {
  const list = vehicles ?? (await companyVehiclesForMatch(companyId))
  const match = matchPolicyVehicle(policy, list)
  let req: string | null | undefined
  if (requested !== undefined) {
    req = requested === null || requested === '' || requested === 'none' ? null : String(requested)
    if (req && !list.some(v => v.id === req)) return { vehicleId: policy.vehicle_id ?? null, match, error: 'Nie znaleziono auta' }
  }
  return { ...resolvePolicyVehicleId(match, policy.vehicle_id, req), match }
}
