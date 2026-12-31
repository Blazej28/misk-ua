import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { loadSite, saveSite } from '@/lib/work-agency/site-server'
import { guardAgency, guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** GET ?company_id — dane agencji, jej własna strona i ogłoszenia. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  // Odpowiedź ma klucz do przysyłania zgłoszeń, więc tylko dla osób, które mogą zmieniać dane modułu
  const g = await guardAgency(q.get('company_id'), q.get('agency'), true)
  return g.error ?? moduleResult('work_agency', await loadSite(g.companyId, g.agency))
}

/** PUT — dane agencji, własna strona i fragment do wklejenia. */
export async function PUT(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  return g.error ?? moduleResult('work_agency', await saveSite(g.companyId, g.agency, b, g.userId))
}
