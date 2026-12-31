import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveSettings } from '@/lib/work-agency/server'

export const dynamic = 'force-dynamic'

/** PUT — wpis do KRAZ, sposób ostrzegania przy cudzoziemcach, złożona informacja roczna. */
export async function PUT(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('work_agency', companyId, true, 'hr')
  if (g.error) return g.error
  if ('project_id' in b && g.access.agencyOnly)
    return moduleResult('work_agency', { error: 'Projekt agencji wybiera właściciel firmy.' })
  return moduleResult('work_agency', await saveSettings(companyId!, b, g.userId))
}
