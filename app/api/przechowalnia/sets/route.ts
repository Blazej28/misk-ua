import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { receiveNewSet } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** POST /api/przechowalnia/sets — przyjęcie nowego kompletu (numer, miejsce, sezon przechowywania, opłata). */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await receiveNewSet(companyId!, body, g.actor)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
