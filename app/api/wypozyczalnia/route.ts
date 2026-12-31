import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { createRental, listAll } from '@/lib/equipment-rental/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — wypożyczenia i sprzęt; `otwarte=1` bez zwróconych i anulowanych. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardModule('equipment_rental', companyId)
  return (
    g.error ?? moduleResult('equipment_rental', await listAll(companyId!, request.nextUrl.searchParams.has('otwarte')))
  )
}

/** POST — nowa rezerwacja. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('equipment_rental', companyId, true)
  return g.error ?? moduleResult('equipment_rental', await createRental(companyId!, b, g.userId), 201)
}
