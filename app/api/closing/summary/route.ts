import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { canSeeBankBalance } from '@/lib/invoicing/api-guard'
import { isCompanyAccountant } from '@/lib/braki/server'
import { loadSummary } from '@/lib/podsumowanie/server'
import { summaryMessage } from '@/lib/podsumowanie/core'
import { sendBroadcast } from '@/lib/office/broadcast-server'
import { DEFAULT_BROADCAST_ROLES } from '@/lib/office/broadcast-core'
import { appUrl } from '@/lib/team-server'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

/** GET /api/closing/summary?company_id&month – podsumowanie miesiąca (podgląd i strona do druku). */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const month = sp.get('month') ?? ''
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_month')
  const g = await requireCompanyAccess(companyId, { permission: 'finance' })
  if (g.error) return g.error
  try {
    // saldo rachunków tylko dla osoby z prawem do salda (jak Pieniądze → Rachunki firmy)
    const s = await loadSummary(companyId!, month, { access: g.access, showCash: await canSeeBankBalance(companyId) })
    return NextResponse.json({ summary: s }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}

/** POST { company_id, month } – „Wyślij klientowi”: Wiadomości + e-mail do właściciela i administratora firmy. */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const month = String(body.month ?? '')
  if (!MONTH_RE.test(month)) return apiError(400, 'invalid_month')
  const g = await requireCompanyAccess(companyId, { permission: 'finance', write: true })
  if (g.error) return g.error
  if (!(await isCompanyAccountant(g.access.user, companyId)))
    return NextResponse.json({ error: 'Podsumowanie wysyła księgowa firmy' }, { status: 403 })
  try {
    // wiadomość idzie też do administratora firmy, który może nie mieć prawa do salda: bez pieniędzy na rachunkach
    const s = await loadSummary(companyId, month)
    const printUrl = `${appUrl()}/podsumowanie-miesiaca?month=${month}&company=${encodeURIComponent(companyId)}`
    const msg = summaryMessage(s, printUrl)
    const res = await sendBroadcast(
      g.access.user,
      {
        subject: msg.subject,
        body: msg.body,
        companyIds: [companyId],
        roles: DEFAULT_BROADCAST_ROLES,
        sendEmail: true,
      },
      [],
    )
    if (res.skippedDuplicate.length)
      return NextResponse.json(
        { error: 'Podsumowanie za ten miesiąc poszło już do klienta w tym tygodniu' },
        { status: 409 },
      )
    if (res.noRecipients.length)
      return NextResponse.json({ error: 'Firma nie ma właściciela ani administratora w aplikacji' }, { status: 400 })
    if (!res.sent) return NextResponse.json({ error: 'Nie udało się wysłać podsumowania' }, { status: 500 })
    return NextResponse.json({ ok: true, emails: res.emails })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
