import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveCandidate } from '@/lib/work-agency/server'
import { guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** POST — nowy wpis: kandydat. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b, ['recruiter'])
  return g.error ?? moduleResult('work_agency', await saveCandidate(g.companyId, g.agency, b, g.userId), 201)
}
