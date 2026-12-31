import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { readLeaseContract } from '@/lib/leases/read-contract'
import { findRegistrationInText, normalizeRegistration } from '@/lib/vehicles/core'

export const maxDuration = 90

/** POST /api/leases/read (multipart: company_id, file) — odczyt umowy / harmonogramu przez AI do formularza „Dodaj leasing”. Nic nie zapisuje. */
export async function POST(request: NextRequest) {
  const fd = await request.formData().catch(() => null)
  const companyId = typeof fd?.get('company_id') === 'string' ? String(fd!.get('company_id')) : null
  const g = await requireCompanyAccess(companyId, { permission: 'fleet', module: 'leases', write: false })
  if (g.error) return g.error
  const f = fd?.get('file')
  if (!(f instanceof File) || f.size === 0) return apiError(400, 'file_choose')
  const supabase = createServiceRoleClient()
  const { data: company } = await supabase.from('companies').select('id, name, nip').eq('id', companyId!).maybeSingle()
  const { reading, error } = await readLeaseContract({
    file: { bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type },
    company: { id: companyId!, name: company?.name ?? '', nip: company?.nip ?? null },
    userId: g.access.user.id,
  })
  if (!reading) return NextResponse.json({ error: error ?? 'Nie odczytano umowy' }, { status: 422 })
  // Auto z „Pojazdy” po VIN albo numerze rejestracyjnym z umowy
  let vehicleId: string | null = null
  if (reading.vehicle) {
    const { data: cars } = await supabase.from('vehicles').select('id, registration, vin').eq('company_id', companyId!)
    const vin = (reading.vehicle.vin ?? '').toUpperCase()
    const reg = normalizeRegistration(reading.vehicle.registration)
    vehicleId =
      (vin.length === 17 ? cars?.find(c => (c.vin ?? '').toUpperCase() === vin)?.id : undefined) ??
      (reg.length >= 4 ? (findRegistrationInText(reg, cars ?? [])?.id ?? null) : null)
  }
  return NextResponse.json({ reading, vehicle_id: vehicleId, warning: error ?? null })
}
