import { NextRequest, NextResponse } from 'next/server'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { companyMonthlyCosts } from '@/lib/it-projects/monthly'

export const dynamic = 'force-dynamic'

/** GET /api/projects/monthly-costs?company_id=… — koszty usług projektów firmy po miesiącach (lista Projekty). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, undefined, 'projects')
  if (g.error) return g.error
  try {
    return NextResponse.json({ costs: await companyMonthlyCosts(companyId!) })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
