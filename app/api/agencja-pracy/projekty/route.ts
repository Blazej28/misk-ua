import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveProject } from '@/lib/work-agency/projects-server'
import { guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** POST — nowy projekt agencji (budowa, kopalnia, stocznia) z firmą i warunkami; `main: true` zakłada projekt główny. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  return g.error ?? moduleResult('work_agency', await saveProject(g.companyId, b, g.access, g.agency), 201)
}
