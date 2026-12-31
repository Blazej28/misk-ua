import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyVehicleHistory, readBody, result } from '@/lib/vehicle-history/api'
import { createVehicle, listVehicles } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — pojazdy firmy z krótką historią (data, rodzaj, przebieg, gwarancje, następne wizyty). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyVehicleHistory(companyId)
  if (g.error) return g.error
  const r = await listVehicles(companyId!)
  if ('error' in r) return errorJson(r.error)
  return NextResponse.json(r)
}

/** POST { company_id, plate, make, model, … } — nowy pojazd (numer rejestracyjny = nazwa). */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardCompanyVehicleHistory(companyId, true)
  if (g.error) return g.error
  return result(await createVehicle(companyId!, b, g.actor), 201)
}
