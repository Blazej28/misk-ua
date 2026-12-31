import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanTripInput } from '@/lib/vehicles/mileage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

type Ctx = { params: Promise<{ tripId: string }> }

/** PATCH /api/vehicles/trips/[tripId] — poprawka przejazdu w kilometrówce. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { tripId } = await params
  const g = await requireRowCompanyAccess('vehicle_trips', tripId, {
    permission: 'documents',
    module: 'vehicles',
    write: true,
  })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanTripInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const { data, error } = await createServiceRoleClient()
    .from('vehicle_trips')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', tripId)
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ trip: data })
}

/** DELETE — usuwa przejazd z kilometrówki (numery kolejnych wpisów się przeliczą). */
export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { tripId } = await params
  const g = await requireRowCompanyAccess('vehicle_trips', tripId, {
    permission: 'documents',
    module: 'vehicles',
    write: true,
  })
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('vehicle_trips').delete().eq('id', tripId)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
