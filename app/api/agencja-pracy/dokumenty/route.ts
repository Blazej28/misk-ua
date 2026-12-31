import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveDoc } from '@/lib/work-agency/projects-server'
import { guardAgencyBody } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** POST { action: 'prepare', file_name, size } → adres wysyłki; { project_id, category, title, path?, … } → dokument projektu. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const g = await guardAgencyBody(b)
  return g.error ?? moduleResult('work_agency', await saveDoc(g.companyId, b, g.access, g.agency), 201)
}
