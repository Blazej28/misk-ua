import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { companyRolesForUser, requireAccountantPanel } from '@/lib/auth/company-access'
import { officeCompanies } from '@/lib/office/server'
import { closingStepsFor } from '@/lib/closing/steps-server'
import { mapLimit, readinessOf, type Readiness } from '@/lib/closing/readiness'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/
/** Najwyżej tylu klientów na raz (większe biura: filtr na Tablicy statusów i Rozliczenie miesiąca klienta) */
const READINESS_MAX = 200

/**
 * GET /api/office/readiness?month=YYYY-MM — gotowość zamknięcia miesiąca każdego klienta biura:
 * kroki z Rozliczenia miesiąca (komplet dokumentów, faktury zaksięgowane, bank, JPK, kwoty wysłane, zamknięcie)
 * jako procent i lista blokad. Liczone osobno od Tablicy statusów, bo trwa dłużej.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? ''
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_period')
  try {
    const all = await officeCompanies(u.scope)
    const companies = all.slice(0, READINESS_MAX)
    const ids = companies.map(c => c.id)
    // rola osoby w każdej firmie: księgowa widzi tylko udostępnione jej rachunki bankowe (jak w Rozliczeniu miesiąca)
    const roleOf = await companyRolesForUser(u.user.id, ids)
    const isSuperAdmin = u.user.role === 'super_admin'
    const result: Record<string, Readiness | null> = {}
    await mapLimit(ids, 6, async id => {
      try {
        const { steps } = await closingStepsFor(id, month, { role: roleOf.get(id) ?? null, isSuperAdmin })
        result[id] = readinessOf(steps)
      } catch {
        result[id] = null
      }
    })
    return NextResponse.json(
      { month, readiness: result, truncated: all.length > READINESS_MAX },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
