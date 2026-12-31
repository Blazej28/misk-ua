import { NextRequest } from 'next/server'
import { jsonError } from '@/lib/auth/company-access'
import { moduleResult } from '@/lib/modules/guard'
import { removeAgency } from '@/lib/work-agency/projects-server'
import { guardAgency } from '@/lib/work-agency/scope'

/** DELETE ?company_id= — usuwa pustą agencję; jej projekt zostaje w „Projektach”. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardAgency(request.nextUrl.searchParams.get('company_id'), null, true)
  if (g.error) return g.error
  if (g.access.agencyOnly) return jsonError(403, 'Agencję usuwa właściciel firmy.')
  return moduleResult('work_agency', await removeAgency(g.companyId, id))
}
