import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deletePremises, savePremises } from '@/lib/premises-rental/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('rentals', 'rental_premises', id, true)
  return g.error ?? moduleResult('rentals', await savePremises(g.companyId, await readBody(request), id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('rentals', 'rental_premises', id, true)
  return g.error ?? moduleResult('rentals', await deletePremises(g.companyId, id))
}
