import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deletePass, updatePass } from '@/lib/service-passes/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** PATCH — dane karnetu albo krok (action: use, undo, cancel, restore). */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('passes', 'service_passes', id, true)
  return g.error ?? moduleResult('passes', await updatePass(g.companyId, id, await readBody(request), g.userId))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('passes', 'service_passes', id, true)
  return g.error ?? moduleResult('passes', await deletePass(g.companyId, id))
}
