import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, notFound, readBody, rowCompany } from '@/lib/przechowalnia/api'
import { addVehicle } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** POST — nowy pojazd klienta (numer rejestracyjny, marka, model, VIN). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('tire_customers', id)
  if (!companyId) return notFound()
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await addVehicle(companyId, id, await readBody(request))
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
