import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveJob } from '@/lib/work-agency/site-server'
import { guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** POST — nowe ogłoszenie o pracy. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  return g.error ?? moduleResult('work_agency', await saveJob(g.companyId, g.agency, b, g.userId), 201)
}
