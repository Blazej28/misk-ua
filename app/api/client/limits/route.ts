import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { companiesLimits } from '@/lib/office/limits-server'

export const dynamic = 'force-dynamic'

/** GET /api/client/limits?company_id=… – limity roczne firmy w bieżącym roku (Panel klienta). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId)
  if (g.error) return g.error
  const today = new Date().toISOString().slice(0, 10)
  try {
    const { ready, rows } = await companiesLimits([companyId!], Number(today.slice(0, 4)), today)
    return NextResponse.json({ ready, year: Number(today.slice(0, 4)), checks: rows[0]?.checks ?? [], revenue: rows[0]?.revenue ?? 0 }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
