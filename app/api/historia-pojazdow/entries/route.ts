import { NextRequest } from 'next/server'
import { guardCompanyVehicleHistory, notFound, readBody, result, rowCompany } from '@/lib/vehicle-history/api'
import { createEntry } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'

/** POST { vehicle_id, kind, performed_on, mileage, description, products, price, … } — nowy wpis w historii auta. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const vehicleId = typeof b.vehicle_id === 'string' ? b.vehicle_id : ''
  const companyId = await rowCompany('vehicle_history_vehicles', vehicleId)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await createEntry(companyId, b, g.actor), 201)
}
