import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { outsideAgency } from '@/lib/work-agency/projects-server'
import { savePlacement } from '@/lib/work-agency/server'
import { guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** POST — nowy wpis: przydział. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  if (g.error) return g.error
  const wrong = await outsideAgency(g.access, g.companyId, b, g.agency, g.agencies)
  return moduleResult(
    'work_agency',
    wrong ? { error: wrong } : await savePlacement(g.companyId, g.agency, b, g.userId),
    201,
  )
}
