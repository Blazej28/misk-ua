import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { addCharge, listCharges } from '@/lib/przechowalnia/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json({ charges: await listCharges(companyId!) })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await addCharge(companyId!, body, g.actor)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
