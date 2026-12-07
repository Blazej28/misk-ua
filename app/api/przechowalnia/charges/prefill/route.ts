import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires } from '@/lib/przechowalnia/api'
import { invoicePrefill } from '@/lib/przechowalnia/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id=…&ids=a,b — nabywca i pozycje do nowej faktury z opłat przechowalni. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const r = await invoicePrefill(companyId!, (sp.get('ids') ?? '').split(','))
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
