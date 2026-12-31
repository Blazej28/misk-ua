import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteEquipment, saveEquipment } from '@/lib/equipment-rental/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('equipment_rental', 'rental_equipment', id, true)
  return g.error ?? moduleResult('equipment_rental', await saveEquipment(g.companyId, await readBody(request), id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('equipment_rental', 'rental_equipment', id, true)
  return g.error ?? moduleResult('equipment_rental', await deleteEquipment(g.companyId, id))
}
