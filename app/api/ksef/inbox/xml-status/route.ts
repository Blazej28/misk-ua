import { apiError } from '@/lib/http/api-errors'
import { canAccessCompany } from '@/lib/auth/company-access'
import { NextRequest, NextResponse } from 'next/server'
import { getRequestUser } from '@/lib/session'
import { companyXmlStatus, startXmlFetch } from '@/lib/ksef/xml-runs'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox/xml-status?company_id=…&start=1
 * Ile faktur firmy ma już pełną treść z KSeF (XML z pozycjami), a ile czeka.
 * start=1: gdy czegoś brakuje, uruchamia pobieranie w tle (o ile już nie trwa).
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return apiError(401, 'login')
  const companyId = request.nextUrl.searchParams.get('company_id')
  if (!companyId) return apiError(400, 'company_missing')
  if (!(await canAccessCompany(user, companyId, { permission: 'ksef' }))) {
    return apiError(403, 'company_forbidden')
  }
  let status = await companyXmlStatus(companyId)
  if (request.nextUrl.searchParams.get('start') === '1' && status.missing > 0 && !status.running) {
    if (await startXmlFetch('import')) status = { ...status, running: true }
  }
  return NextResponse.json(status)
}
