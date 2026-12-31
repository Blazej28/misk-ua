import { NextRequest, NextResponse } from 'next/server'
import { accountantCompanyIds, requireAccountantPanel } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { officeCompanies } from '@/lib/office/server'
import { czuwanieAlerts, defaultCzuwanieMonth, todayPl } from '@/lib/czuwanie/server'
import { proposalsOffFor } from '@/lib/modules/server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * GET /api/office/czuwanie?month=RRRR-MM – „MiSKa proponuje” dla wszystkich klientów księgowej (Panel księgowej):
 * firmy, w których brakuje faktur sprzedaży dla stałych odbiorców.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const today = todayPl()
  const raw = request.nextUrl.searchParams.get('month') ?? ''
  const month = MONTH_RE.test(raw) ? raw : defaultCzuwanieMonth(today)
  try {
    // superadmin (scope = null): tylko firmy, w których sam jest księgową – nie cała platforma
    const scope = u.scope ?? (await accountantCompanyIds(u.user.id))
    const db = createServiceRoleClient()
    const off = await proposalsOffFor(u.user.id)
    const companies = (await officeCompanies(scope)).filter(c => !off.has(c.id))
    const alerts = await czuwanieAlerts(
      db,
      companies.map(c => c.id),
      month,
      today,
    )
    const rows = companies
      .filter(c => alerts.has(c.id))
      .map(c => ({ company_id: c.id, name: c.name, alerts: alerts.get(c.id)! }))
    return NextResponse.json({ month, companies: rows })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
