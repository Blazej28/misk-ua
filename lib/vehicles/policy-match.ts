import { createServiceRoleClient } from '@/lib/supabase/server'
import { fetchAll } from '@/lib/supabase/fetch-all'
import { companiesWithModuleDisabled } from '@/lib/modules/server'
import {
  matchPolicyVehicle,
  resolvePolicyVehicleId,
  type MatchVehicle,
  type PolicyForMatch,
  type PolicyVehicleMatch,
} from './policy-vehicle'

/** Auta firmy do dopasowania polis (z zarchiwizowanymi, żeby stare polisy sprzedanych aut nie traciły przypisania). */
export async function companyVehiclesForMatch(companyId: string): Promise<MatchVehicle[]> {
  const { data, error } = await createServiceRoleClient()
    .from('vehicles')
    .select('id, registration, vin, make, model, archived_at')
    .eq('company_id', companyId)
  // Bez listy aut polisy wyglądałyby na nieprzypisane – błąd odczytu nie może odpiąć aut
  if (error) throw new Error(error.message)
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
    if (req && !list.some(v => v.id === req))
      return { vehicleId: policy.vehicle_id ?? null, match, error: 'Nie znaleziono auta' }
  }
  return { ...resolvePolicyVehicleId(match, policy.vehicle_id, req), match }
}

/**
 * Zapis przypisań polisa → auto w firmie. Woła to tylko kod z prawem zapisu: dodanie / zmiana auta
 * (autor w Historii działań) i codzienny cron. Odczyt listy polis niczego nie zapisuje.
 * Można wywoływać wielokrotnie: zapisuje tylko różnice. Wyłączony moduł Polisy = bez zmian.
 */
export async function syncPolicyVehicles(companyId: string): Promise<number> {
  if ((await companiesWithModuleDisabled([companyId], 'insurance')).has(companyId)) return 0
  const supabase = createServiceRoleClient()
  const [policies, vehicles] = await Promise.all([
    fetchAll<PolicyForMatch & { id: string }>((from, to) =>
      supabase
        .from('insurance_policies')
        .select('id, policy_type, insured_object, notes, vehicle_id')
        .eq('company_id', companyId)
        .order('id')
        .range(from, to),
    ),
    companyVehiclesForMatch(companyId),
  ])
  let changed = 0
  for (const p of policies) {
    const { vehicleId } = resolvePolicyVehicleId(matchPolicyVehicle(p, vehicles), p.vehicle_id)
    if (vehicleId === (p.vehicle_id ?? null)) continue
    const { error } = await supabase
      .from('insurance_policies')
      .update({ vehicle_id: vehicleId })
      .eq('id', p.id)
      .eq('company_id', companyId)
    if (error) throw new Error(error.message)
    changed++
  }
  return changed
}

/** Cron: przypisania we wszystkich firmach z polisami (np. auto dodane, gdy moduł Polisy był wyłączony). */
export async function syncAllPolicyVehicles(deadline: number): Promise<{ companies: number; changed: number }> {
  const supabase = createServiceRoleClient()
  const rows = await fetchAll<{ company_id: string }>((from, to) =>
    supabase.from('insurance_policies').select('company_id').order('id').range(from, to),
  )
  const out = { companies: 0, changed: 0 }
  for (const companyId of new Set(rows.map(r => r.company_id))) {
    if (Date.now() > deadline) break
    out.changed += await syncPolicyVehicles(companyId)
    out.companies++
  }
  return out
}
