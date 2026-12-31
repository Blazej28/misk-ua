import { NextRequest } from 'next/server'
import { guardModule, guardModuleRow, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { deleteDoc, docUrl, saveDoc } from '@/lib/work-agency/projects-server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ id: string }> }

/** GET ?company_id= — podpisany link (5 min) do pliku dokumentu agencji. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardModule('work_agency', companyId, false, 'hr')
  return g.error ?? moduleResult('work_agency', await docUrl(companyId!, id, g.access))
}

/** PATCH — nazwa, ważność albo inny projekt dokumentu. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('work_agency', 'company_contracts', id, true, 'hr')
  return g.error ?? moduleResult('work_agency', await saveDoc(g.companyId, await readBody(request), g.access, null, id))
}

export async function DELETE(_request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await guardModuleRow('work_agency', 'company_contracts', id, true, 'hr')
  return g.error ?? moduleResult('work_agency', await deleteDoc(g.companyId, id, g.access))
}
