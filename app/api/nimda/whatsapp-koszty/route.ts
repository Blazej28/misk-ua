import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireSuperAdminUser } from '@/lib/auth/company-access'
import { isMonth } from '@/lib/billing/usage'
import { whatsappCostReport } from '@/lib/whatsapp/meta-costs'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * GET /api/nimda/whatsapp-koszty?month=YYYY-MM (tylko superadmin)
 * WhatsApp MiSKi w miesiącu: wiadomości z naszej bazy (przychodzące, wychodzące, firmy)
 * oraz liczba i koszt wiadomości wg Meta (kategorie cennika, płatne i bezpłatne). Bez treści wiadomości.
 */
export async function GET(request: NextRequest) {
  const g = await requireSuperAdminUser()
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month') || new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'month_format')
  try {
    return NextResponse.json(await whatsappCostReport(month), { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[nimda/whatsapp-koszty]', (e as Error).message)
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message) || 'Błąd bazy')
  }
}
