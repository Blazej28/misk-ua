import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { assignVehicle } from '@/lib/fuel-cards/server'

export const dynamic = 'force-dynamic'

/** PATCH { vehicle_id } — auto przy jednej transakcji. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardModuleRow('fuel_cards', 'fuel_card_transactions', id, true, 'fleet')
  if (g.error) return g.error
  const b = await readBody(request)
  return moduleResult('fuel_cards', await assignVehicle(g.companyId, id, b.vehicle_id ?? null, g.userId))
}
