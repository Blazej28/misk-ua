import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { loadCashReports, saveCashReports, CASH_TABLE_MISSING } from '@/lib/cash-register/server'
import { cashInputFromBody, canWriteCash, cashScope } from '@/lib/cash-register/access'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/** GET /api/invoicing/cash-reports?company_id=…&from=RRRR-MM&to=RRRR-MM — sprzedaż z kasy (raporty) w miesiącach. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { ownOnly: true })
  if (g.error) return g.error
  const scope = cashScope(g.access)
  if (!scope) return NextResponse.json({ error: 'Nie masz dostępu do tej części aplikacji' }, { status: 403 })
  const from = sp.get('from')
  const to = sp.get('to')
  try {
    const r = await loadCashReports(companyId!, {
      fromMonth: from && MONTH_RE.test(from) ? from : undefined,
      toMonth: to && MONTH_RE.test(to) ? to : undefined,
      withDocuments: true,
      createdBy: scope.ownOnly ? g.access.user.id : undefined,
    })
    return NextResponse.json({ ...r, canEdit: canWriteCash(g.access.permissions) })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** POST /api/invoicing/cash-reports — sprzedaż z kasy wpisana ręcznie (bez skanu). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await requireCompanyAccess(companyId, { module: 'cash_register', ownOnly: true, write: true })
  if (g.error) return g.error
  if (!cashScope(g.access) || !canWriteCash(g.access.permissions))
    return NextResponse.json({ error: 'Nie masz uprawnień do dodawania sprzedaży' }, { status: 403 })
  const input = cashInputFromBody(body)
  const r = await saveCashReports({
    companyId: companyId!,
    inputs: [input],
    source: 'manual',
    userId: g.access.user.id,
  })
  if (!r.ready) return NextResponse.json({ error: CASH_TABLE_MISSING }, { status: 503 })
  if (r.errors.length) return NextResponse.json({ error: r.errors[0] }, { status: 400 })
  if (r.duplicates)
    return NextResponse.json({ error: 'Taki raport (te same daty i kwota brutto) już jest zapisany.' }, { status: 409 })
  return NextResponse.json({ report: r.saved[0] })
}
