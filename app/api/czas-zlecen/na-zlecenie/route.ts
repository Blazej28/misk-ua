import { NextRequest } from 'next/server'
import { guardModule, moduleResult } from '@/lib/modules/guard'
import { readBody } from '@/lib/vehicle-history/api'
import { moveToServiceOrder } from '@/lib/job-time/server'

export const dynamic = 'force-dynamic'

/** POST { company_id, order_id } — nierozliczone godziny ze zlecenia serwisowego jako robocizna na jego karcie. */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardModule('job_time', companyId, true)
  return g.error ?? moduleResult('job_time', await moveToServiceOrder(companyId!, String(b.order_id ?? ''), g.userId))
}
