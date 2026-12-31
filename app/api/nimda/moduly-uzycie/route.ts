import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { isMonth } from '@/lib/billing/usage'
import { moduleUsageReport } from '@/lib/modules/usage-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/nimda/moduly-uzycie?month=YYYY-MM (tylko superadmin)
 * Użycie i zużycie modułów w miesiącu: firmy z modułem, aktywne firmy i osoby, wejścia, czas, AI, koszt.
 * Sumy na moduł – bez treści dokumentów i bez listy osób.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'month_format')
  try {
    return NextResponse.json(await moduleUsageReport(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[nimda/moduly-uzycie]', (e as Error).message)
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message) || 'Błąd bazy')
  }
}
