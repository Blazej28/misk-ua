import { NextRequest, NextResponse } from 'next/server'
import {
  errorJson,
  guardCompanyVehicleHistory,
  notFound,
  readBody,
  result,
  rowCompany,
} from '@/lib/vehicle-history/api'
import { deleteVehicle, getVehicle, updateVehicle, vehicleEntries } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET — karta pojazdu z całą historią i zdjęciami. */
export async function GET(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_vehicles', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId)
  if (g.error) return g.error
  const vehicle = await getVehicle(companyId, id)
  if (!vehicle) return notFound()
  const h = await vehicleEntries(companyId, id)
  if ('error' in h) return errorJson(h.error)
  return NextResponse.json({ vehicle, ...h })
}

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_vehicles', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await updateVehicle(companyId, id, await readBody(request)))
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('vehicle_history_vehicles', id)
  if (!companyId) return notFound()
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await deleteVehicle(companyId, id))
}
