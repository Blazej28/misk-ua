import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { updateCard } from '@/lib/fuel-cards/server'

export const dynamic = 'force-dynamic'

/** PATCH { vehicle_id, driver, provider, active } — auto i kierowca karty. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardModuleRow('fuel_cards', 'fuel_cards', id, true, 'fleet')
  return g.error ?? moduleResult('fuel_cards', await updateCard(g.companyId, id, await readBody(request), g.userId))
}
