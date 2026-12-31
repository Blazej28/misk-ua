import { NextRequest, NextResponse } from 'next/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { salesReport } from '@/lib/reports/sales'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

/**
 * GET /api/client/reports/sales?company_id=…&from=YYYY-MM-DD&to=YYYY-MM-DD&fetch=1
 * Zestawienie sprzedaży: faktury sprzedażowe według kontrahentów, rodzaju sprzedaży i stawek VAT.
 * fetch=1: gdy brakuje treści faktur (potrzebnej do rodzaju sprzedaży), uruchamia w tle pobieranie paczkowe z KSeF.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompany(companyId, undefined, 'reports', 'reports')
  if (g.error) return g.error
  const today = todayInCountry()
  const from = isDate(sp.get('from')) ? sp.get('from')! : `${today.slice(0, 4)}-01-01`
  const to = isDate(sp.get('to')) ? sp.get('to')! : today
  if (from > to) return NextResponse.json({ error: 'Data „od” jest późniejsza niż „do”' }, { status: 400 })
  try {
    return NextResponse.json({
      period: { from, to },
      ...(await salesReport(companyId!, from, to, sp.get('fetch') === '1')),
    })
  } catch (e) {
    return dbError((e as Error).message)
  }
}
