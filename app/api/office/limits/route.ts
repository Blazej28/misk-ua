import { NextRequest, NextResponse } from 'next/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { officeCompanies } from '@/lib/office/server'
import { companiesLimits } from '@/lib/office/limits-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/**
 * GET /api/office/limits?year=YYYY – limity roczne klientów biura (zwolnienie z VAT, ryczałt, KPiR → pełne księgi):
 * sprzedaż netto narastająco, % limitu, prognoza na koniec roku. Najpierw przekroczone i bliskie limitu.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const today = todayInCountry()
  const y = Number(request.nextUrl.searchParams.get('year') ?? today.slice(0, 4))
  const year = Number.isInteger(y) && y >= 2024 && y <= Number(today.slice(0, 4)) ? y : Number(today.slice(0, 4))
  try {
    const companies = await officeCompanies(u.scope)
    const { ready, rows } = await companiesLimits(
      companies.map(c => c.id),
      year,
      today,
    )
    const rank = (r: (typeof rows)[number]) =>
      Math.max(0, ...r.checks.map(c => (c.level === 'over' ? 2 : c.level === 'near' ? 1 : 0) * 1000 + c.pct))
    const clients = rows
      .filter(r => r.checks.length)
      .sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name, 'pl'))
    return NextResponse.json({ year, ready, clients }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}
