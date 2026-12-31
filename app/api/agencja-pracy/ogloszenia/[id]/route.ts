import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteJob, saveJob } from '@/lib/work-agency/site-server'
import { guardAgencyRow } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardAgencyRow('agency_jobs', id)
  if (g.error) return g.error
  return moduleResult('work_agency', await saveJob(g.companyId, g.agency, await readBody(request), g.userId, id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardAgencyRow('agency_jobs', id)
  return g.error ?? moduleResult('work_agency', await deleteJob(g.companyId, id))
}
