import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveEquipment } from '@/lib/equipment-rental/server'

export const dynamic = 'force-dynamic'

/** POST — nowy sprzęt do wypożyczania. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('equipment_rental', companyId, true)
  return g.error ?? moduleResult('equipment_rental', await saveEquipment(companyId!, b), 201)
}
