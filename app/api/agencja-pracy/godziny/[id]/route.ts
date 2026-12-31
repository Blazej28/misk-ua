import { NextRequest } from 'next/server'
import { moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { changeSheet } from '@/lib/work-agency/hours-server'
import { guardAgencyRow } from '@/lib/work-agency/scope'

export const dynamic = 'force-dynamic'

/**
 * PATCH { action: 'submit', note, updated_at } – brygadzista wysyła do sprawdzenia; { action: 'check', checked, updated_at }
 * – odhaczone osoby; { action: 'return', note, updated_at }; { action: 'approve', name, on, checked, updated_at }; { action: 'reopen' }
 */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardAgencyRow('agency_timesheets', id, ['foreman'])
  if (g.error) return g.error
  return moduleResult('work_agency', await changeSheet(g.companyId, id, await readBody(request), g.access))
}
