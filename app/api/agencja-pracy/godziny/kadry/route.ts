import { NextRequest } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { canSendToPayroll, sendToPayroll } from '@/lib/work-agency/hours-server'

export const dynamic = 'force-dynamic'

/** POST { company_id, period, confirm } — zatwierdzone godziny miesiąca do List obecności w Kadrach. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('work_agency', companyId, true, 'hr')
  if (g.error) return g.error
  if (!canSendToPayroll(g.access)) return jsonError(403, 'Godziny przekazuje do Kadr osoba z dostępem do Kadr.')
  return moduleResult('work_agency', await sendToPayroll(companyId!, b.period, b.confirm === true, g.userId))
}
