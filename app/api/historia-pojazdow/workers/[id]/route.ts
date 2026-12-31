import { NextRequest } from 'next/server'
import { guardCompanyVehicleHistory, notFound, readBody, result, rowCompany } from '@/lib/vehicle-history/api'
import { deleteWorker, updateWorker } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_workers', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await updateWorker(companyId, id, await readBody(request)))
}

/** DELETE — usuwa pracownika z listy (jego wpisy w historii zostają). */
export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_workers', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await deleteWorker(companyId, id))
}
