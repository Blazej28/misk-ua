import { NextRequest } from 'next/server'
import { guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveProject } from '@/lib/work-agency/projects-server'
import { agencyOfProject, permittedAgencies } from '@/lib/work-agency/scope'

/** PATCH — dane projektu agencji i warunki uzgodnione z firmą. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardModuleRow('work_agency', 'projects', id, true, 'hr')
  if (g.error) return g.error
  const agency = await agencyOfProject(g.companyId, id, await permittedAgencies(g.companyId, g.access))
  return moduleResult(
    'work_agency',
    agency
      ? await saveProject(g.companyId, await readBody(request), g.access, agency, id)
      : { error: 'Nie znaleziono projektu agencji.' },
  )
}
