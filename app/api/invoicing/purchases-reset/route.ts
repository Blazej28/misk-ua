import { after, NextRequest, NextResponse } from 'next/server'
import { guardCompany } from '@/lib/invoicing/api-guard'
import { checkCompanyIfClosed } from '@/lib/closing/check'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { isDay, resetPlan, resetUnpaid } from '@/lib/invoicing/unpaid-reset'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const BAD_DAY = 'Podaj dzień w formacie RRRR-MM-DD'

/** GET ?company_id&before=RRRR-MM-DD – ile faktur zakupowych i na jaką kwotę obejmie „Zacznij od nowa”. */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams
  const companyId = p.get('company_id')
  const g = await guardCompany(companyId, 'documents', undefined, undefined, true)
  if (g.error) return g.error
  const before = p.get('before')
  if (!isDay(before)) return NextResponse.json({ error: BAD_DAY }, { status: 400 })
  try {
    const { count, total, upcomingCount, upcomingTotal } = await resetPlan(
      createServiceRoleClient(),
      companyId!,
      before,
    )
    return NextResponse.json({ count, total, upcomingCount, upcomingTotal })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 500 })
  }
}

/**
 * POST { company_id, before, keep_upcoming } – oznacza niezapłacone faktury zakupowe sprzed dnia `before` jako zapłacone.
 * Cofnięcie: POST /api/cofnij z numerem operacji z nagłówka x-misk-op.
 */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompany(companyId, 'documents', undefined, undefined, true)
  if (g.error) return g.error
  if (!isDay(body.before)) return NextResponse.json({ error: BAD_DAY }, { status: 400 })
  try {
    const r = await resetUnpaid(createServiceRoleClient(), companyId!, body.before, body.keep_upcoming !== false)
    after(() => checkCompanyIfClosed(companyId!))
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: 500 })
  }
}
