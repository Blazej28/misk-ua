import { NextRequest } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { addAgency } from '@/lib/work-agency/projects-server'
import { guardAgencyBody } from '@/lib/work-agency/scope'

/** POST { company_id, name } albo { company_id, project_id } — kolejna agencja tej samej firmy pod własną nazwą. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  if (g.error) return g.error
  if (g.access.agencyOnly) return jsonError(403, 'Kolejną agencję zakłada właściciel firmy.')
  return moduleResult('work_agency', await addAgency(g.companyId, b, g.userId), 201)
}
