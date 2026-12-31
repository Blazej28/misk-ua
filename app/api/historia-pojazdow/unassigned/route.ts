import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyVehicleHistory } from '@/lib/vehicle-history/api'
import { unassignedEntries } from '@/lib/vehicle-history/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — wpisy z WhatsAppa bez numeru rejestracyjnego (do przypisania do pojazdu). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyVehicleHistory(companyId)
  if (g.error) return g.error
  const r = await unassignedEntries(companyId!)
  if ('error' in r) return errorJson(r.error)
  return NextResponse.json(r)
}
