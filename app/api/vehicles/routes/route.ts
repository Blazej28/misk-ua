import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess, requireRowCompanyAccess } from '@/lib/auth/company-access'
import { cleanRouteInput } from '@/lib/vehicles/mileage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

/** POST /api/vehicles/routes — stała trasa firmy do szybkiego wpisu w kilometrówce. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error
  const { fields, error: invalid } = cleanRouteInput(b)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const { data, error } = await createServiceRoleClient()
    .from('vehicle_routes')
    .insert({ ...fields, company_id: companyId })
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ route: data })
}

/** DELETE /api/vehicles/routes?id=… — usuwa stałą trasę (przejazdy zostają). */
export async function DELETE(request: NextRequest) {
  const id = new URL(request.url).searchParams.get('id')
  const g = await requireRowCompanyAccess('vehicle_routes', id, {
    permission: 'documents',
    module: 'vehicles',
    write: true,
  })
  if (g.error) return g.error
  const { error } = await createServiceRoleClient().from('vehicle_routes').delete().eq('id', id!)
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
