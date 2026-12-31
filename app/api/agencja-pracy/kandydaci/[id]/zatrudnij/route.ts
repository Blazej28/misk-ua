import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { hireCandidate } from '@/lib/work-agency/server'
import { guardAgencyRow } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/** POST — „Zatrudnij”: kandydat trafia do kartoteki Kadr (i do zamówienia firmy). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardAgencyRow('agency_candidates', id)
  return (
    g.error ??
    moduleResult('work_agency', await hireCandidate(g.companyId, g.agency, id, await readBody(request), g.userId), 201)
  )
}
