import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { createCustomer } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** POST /api/przechowalnia/customers — nowy klient przechowalni (opcjonalnie od razu z rejestracją pojazdu). */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await createCustomer(companyId!, body, g.actor)
  if ('error' in r) return errorJson(r.error)
  return NextResponse.json(r)
}
