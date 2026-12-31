import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { loadHours, saveHours } from '@/lib/work-agency/hours-server'
import { guardAgency, guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** GET ?company_id=&period=RRRR-MM — godziny ze wszystkich stanowisk w miesiącu. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const g = await guardAgency(sp.get('company_id'), sp.get('agency'), false, ['foreman'])
  if (g.error) return g.error
  const res = moduleResult('work_agency', await loadHours(g.companyId, g.agency, sp.get('period'), g.access))
  res.headers.set('Cache-Control', 'no-store')
  return res
}

/** PUT — godziny ludzi na jednym stanowisku w miesiącu. */
export async function PUT(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b, ['foreman'])
  if (g.error) return g.error
  return moduleResult('work_agency', await saveHours(g.companyId, g.agencies, b, g.access))
}
