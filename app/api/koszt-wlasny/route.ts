import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { jsonError, requireCompanyAccess, requireSuperAdminUser } from '@/lib/auth/company-access'
import { canSeeOwnCost, ownCostReport, saveOwnCostSettings, syncInfraCosts } from '@/lib/billing/own-cost'
import { isMonth } from '@/lib/billing/usage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Koszt własny MiSK – zakładka „Koszt MiSK” w firmie z ustawień (domyślnie THE GOLDFISH) i /nimda/koszt-wlasny.
 * Dostęp: superadmin albo Właściciel / Administrator tej firmy.
 */
async function guard(companyId: string | null) {
  if (!companyId) {
    const u = await requireSuperAdminUser()
    return u.error ? { error: u.error } : { superAdmin: true }
  }
  // Odświeżenie kosztów MiSK nie zmienia danych firmy – stąd świadomie bez wymogu zapisu
  const g = await requireCompanyAccess(companyId, { write: false })
  if (g.error) return { error: g.error }
  if (!(await canSeeOwnCost(companyId, g.access.role, g.access.isSuperAdmin)))
    return { error: jsonError(403, 'Koszt MiSK widać tylko w firmie, która go prowadzi') }
  return { superAdmin: g.access.isSuperAdmin }
}

/** GET ?month=RRRR-MM[&companyId=…] → raport miesiąca. */
export async function GET(request: NextRequest) {
  const g = await guard(request.nextUrl.searchParams.get('companyId'))
  if (g.error) return g.error
  const month = request.nextUrl.searchParams.get('month') || todayInCountry().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'month_format')
  try {
    const report = await ownCostReport(month)
    return NextResponse.json({ ...report, can_edit: !!g.superAdmin }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    console.error('[koszt-wlasny]', (e as Error).message)
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message) || 'Błąd bazy')
  }
}

/** POST { companyId?, days? } → pobierz teraz koszty z Vercel i AI Gateway. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as { companyId?: string; days?: number }
  const g = await guard(body.companyId ?? null)
  if (g.error) return g.error
  try {
    return NextResponse.json(await syncInfraCosts(Number(body.days) || 31, Date.now() + 50_000))
  } catch (e) {
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message))
  }
}

/** PUT { settings } → ustawienia (tylko superadmin): rachunek Supabase, inne koszty, NIP firmy z zakładką. */
export async function PUT(request: NextRequest) {
  const u = await requireSuperAdminUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as { settings?: unknown }
  try {
    return NextResponse.json({ settings: await saveOwnCostSettings(body.settings ?? {}) })
  } catch (e) {
    return jsonError(safeErrorStatus((e as Error).message), safeErrorText((e as Error).message))
  }
}
