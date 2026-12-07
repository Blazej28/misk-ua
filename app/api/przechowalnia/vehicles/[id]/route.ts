import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { deleteVehicle, updateVehicle } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_vehicles', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await updateVehicle(companyId, id, await readBody(request))
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}

export async function DELETE(_r: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = await rowCompany('tire_vehicles', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await deleteVehicle(companyId, id)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
