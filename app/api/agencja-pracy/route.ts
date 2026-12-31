import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { seesAllWorkers } from '@/lib/work-agency/projects-server'
import { agencyView } from '@/lib/work-agency/roles'
import { loadAgency } from '@/lib/work-agency/server'
import { guardAgency } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — kandydaci, zamówienia, przydziały i osoby z Kadr potrzebne w module „Agencja pracy”. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams
  const g = await guardAgency(q.get('company_id'), q.get('agency'), false, ['foreman', 'recruiter'])
  if (g.error) return g.error
  const all = await loadAgency(g.companyId, g.agency, g.agencies, g.access.agencyOnly, seesAllWorkers(g.access))
  // Brygadzista i rekruter: tylko ich część, bez stawek firmy i dokumentów
  const res = moduleResult('work_agency', 'error' in all || !g.access.agency ? all : agencyView(all, g.access.agency))
  // Dane kandydatów i pracowników nie zostają w pamięci przeglądarki
  res.headers.set('Cache-Control', 'no-store')
  return res
}
