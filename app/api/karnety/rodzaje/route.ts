import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { saveType } from '@/lib/service-passes/server'

export const dynamic = 'force-dynamic'

/** POST — nowy rodzaj karnetu. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('passes', companyId, true)
  return g.error ?? moduleResult('passes', await saveType(companyId!, b), 201)
}
