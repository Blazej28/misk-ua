import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { outsideAgency } from '@/lib/work-agency/projects-server'
import { deleteOrder, saveOrder } from '@/lib/work-agency/server'
import { guardAgencyRow } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardAgencyRow('agency_orders', id)
  if (g.error) return g.error
  const b = await readBody(request)
  const wrong = await outsideAgency(g.access, g.companyId, b, g.agency, g.agencies)
  return moduleResult('work_agency', wrong ? { error: wrong } : await saveOrder(g.companyId, g.agency, b, g.userId, id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardAgencyRow('agency_orders', id)
  return g.error ?? moduleResult('work_agency', await deleteOrder(g.companyId, id))
}
