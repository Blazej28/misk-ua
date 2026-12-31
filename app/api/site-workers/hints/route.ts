import { NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { acceptedHours } from '@/lib/site-workers/service'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const PERIOD = /^\d{4}-\d{2}$/

/**
 * GET /api/site-workers/hints?company_id=…&period=YYYY-MM (albo &from&to)
 * Zaakceptowane godziny z dziennika budów na pracownika – SZACUNKOWA podpowiedź do wypłaty (Kadry)
 * albo do faktury podwykonawcy. Nie jest to oficjalna kwota.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'site_workers', 'site_workers')
  if (g.error) return g.error
  let from = sp.get('from')
  let to = sp.get('to')
  const period = sp.get('period')
  if (period && PERIOD.test(period)) {
    from = `${period}-01`
    const d = new Date(`${period}-01T12:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() + 1)
    d.setUTCDate(0)
    to = d.toISOString().slice(0, 10)
  }
  if (!from || !to || !DATE.test(from) || !DATE.test(to))
    return NextResponse.json({ error: 'Podaj okres' }, { status: 400 })
  try {
    return NextResponse.json({ from, to, workers: await acceptedHours(companyId!, from, to) })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
