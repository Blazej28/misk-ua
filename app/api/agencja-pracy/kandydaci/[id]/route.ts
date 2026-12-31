import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteCandidate, saveCandidate } from '@/lib/work-agency/server'
import { guardAgencyRow } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardAgencyRow('agency_candidates', id, ['recruiter'])
  return (
    g.error ??
    moduleResult('work_agency', await saveCandidate(g.companyId, g.agency, await readBody(request), g.userId, id))
  )
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardAgencyRow('agency_candidates', id)
  return g.error ?? moduleResult('work_agency', await deleteCandidate(g.companyId, id))
}
