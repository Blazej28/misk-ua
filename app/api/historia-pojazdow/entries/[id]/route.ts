import { NextRequest } from 'next/server'
import { guardCompanyVehicleHistory, notFound, readBody, result, rowCompany } from '@/lib/vehicle-history/api'
import { deleteEntry, updateEntry } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** PATCH — zmiana wpisu (także przypisanie wpisu z WhatsAppa do innego pojazdu: vehicle_id). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_entries', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await updateEntry(companyId, id, await readBody(request)))
}

/** DELETE — usuwa wpis razem z jego zdjęciami i plikami. */
export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_entries', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await deleteEntry(companyId, id))
}
