import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { listAll, sellPass } from '@/lib/service-passes/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — karnety klientów i rodzaje karnetów. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardModule('passes', companyId)
  return g.error ?? moduleResult('passes', await listAll(companyId!))
}

/** POST — sprzedaż karnetu. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('passes', companyId, true)
  return g.error ?? moduleResult('passes', await sellPass(companyId!, b, g.userId), 201)
}
