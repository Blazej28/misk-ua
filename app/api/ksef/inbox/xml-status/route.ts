import { NextRequest, NextResponse } from 'next/server'
import { getRequestUser, hasCompanyAccess } from '@/lib/session'
import { companyXmlStatus, startXmlFetch } from '@/lib/ksef/xml-runs'

export const dynamic = 'force-dynamic'

/**
 * GET /api/ksef/inbox/xml-status?company_id=…&start=1
 * Ile faktur firmy ma już pełną treść z KSeF (XML z pozycjami), a ile czeka.
 * start=1: gdy czegoś brakuje, uruchamia pobieranie w tle (o ile już nie trwa).
 */
export async function GET(request: NextRequest) {
  const user = await getRequestUser()
  if (!user) return NextResponse.json({ error: 'Zaloguj się ponownie' }, { status: 401 })
  const companyId = request.nextUrl.searchParams.get('company_id')
  if (!companyId) return NextResponse.json({ error: 'Brak company_id' }, { status: 400 })
  if (!(await hasCompanyAccess(user.id, companyId, user.role, 'ksef'))) {
    return NextResponse.json({ error: 'Brak dostępu do firmy' }, { status: 403 })
  }
  let status = await companyXmlStatus(companyId)
  if (request.nextUrl.searchParams.get('start') === '1' && status.missing > 0 && !status.running) {
    if (await startXmlFetch('import')) status = { ...status, running: true }
  }
  return NextResponse.json(status)
}
