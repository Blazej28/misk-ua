import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteType, saveType } from '@/lib/service-passes/server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('passes', 'service_pass_types', id, true)
  return g.error ?? moduleResult('passes', await saveType(g.companyId, await readBody(request), id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('passes', 'service_pass_types', id, true)
  return g.error ?? moduleResult('passes', await deleteType(g.companyId, id))
}
