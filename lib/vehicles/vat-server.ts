import { createServiceRoleClient } from '@/lib/supabase/server'
import type { VatVehicle } from './vat'

/** Auta firmy do rozpoznania faktur za paliwo i koszty auta (bez zarchiwizowanych). */
export async function companyVatVehicles(companyId: string): Promise<VatVehicle[]> {
  const { data } = await createServiceRoleClient()
    .from('vehicles')
    .select('id, registration, vat_class, vat26_date')
    .eq('company_id', companyId)
    .is('archived_at', null)
  return (data ?? []) as VatVehicle[]
}
