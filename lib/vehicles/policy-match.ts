import { createServiceRoleClient } from '@/lib/supabase/server'
import { findRegistrationInText } from './core'

/** Auto firmy, którego numer rejestracyjny jest w przedmiocie ubezpieczenia / notatkach polisy (null, gdy brak). */
export async function vehicleIdFromText(companyId: string, ...texts: (string | null | undefined)[]): Promise<string | null> {
  const text = texts.filter(Boolean).join(' ')
  if (!text) return null
  const { data } = await createServiceRoleClient().from('vehicles').select('id, registration').eq('company_id', companyId).is('archived_at', null)
  return findRegistrationInText(text, (data ?? []) as { id: string; registration: string }[])?.id ?? null
}

/** Sprawdza, czy auto należy do firmy. '' / null = bez auta; undefined = auto spoza firmy. */
export async function vehicleInCompany(companyId: string, v: unknown): Promise<string | null | undefined> {
  if (v === null || v === '' || v === 'none') return null
  const { data } = await createServiceRoleClient().from('vehicles').select('company_id').eq('id', String(v)).maybeSingle()
  return data && data.company_id === companyId ? String(v) : undefined
}
