import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveMonth } from '@/lib/premises-rental/server'

export const dynamic = 'force-dynamic'

/** POST — rozliczenie miesiąca { tenancy_id, month, lines?, paid_on? }. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('rentals', companyId, true)
  return g.error ?? moduleResult('rentals', await saveMonth(companyId!, b, g.userId), 201)
}
