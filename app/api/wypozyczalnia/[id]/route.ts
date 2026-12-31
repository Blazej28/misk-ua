import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteRental, rentalDetails, updateRental } from '@/lib/equipment-rental/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function GET(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('equipment_rental', 'equipment_rentals', id)
  return g.error ?? moduleResult('equipment_rental', await rentalDetails(g.companyId, id))
}

/** PATCH — zmiana danych albo krok { action: issue | return | undo | cancel, day }. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('equipment_rental', 'equipment_rentals', id, true)
  return g.error ?? moduleResult('equipment_rental', await updateRental(g.companyId, id, await readBody(request)))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('equipment_rental', 'equipment_rentals', id, true)
  return g.error ?? moduleResult('equipment_rental', await deleteRental(g.companyId, id))
}
