import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { canAccessCompany, requireUser } from '@/lib/auth/company-access'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { missingMessage, type MissingItem } from '@/lib/braki/core'
import { monthLabelPl } from '@/lib/ksef/booking-month'
import { sendBroadcast } from '@/lib/office/broadcast-server'
import { DEFAULT_BROADCAST_ROLES } from '@/lib/office/broadcast-core'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { isCompanyAccountant } from '@/lib/braki/server'
import { allRows } from '@/lib/supabase/fetch-all'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/**
 * POST /api/braki/send { company_id, month } – „Wyślij listę braków do klienta”: rozmowa w Wiadomościach
 * i e-mail do właściciela i administratora firmy z otwartymi pozycjami miesiąca (mechanizm Komunikatów do klientów).
 */
export async function POST(request: NextRequest) {
  const u = await requireUser()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(body.company_id ?? '')
  const month = String(body.month ?? '')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return apiError(400, 'invalid_month')
  if (
    !(await canAccessCompany(u.user, companyId, { view: 'accounting', write: true })) ||
    !(await isCompanyAccountant(u.user, companyId))
  )
    return NextResponse.json({ error: 'Listę braków wysyła księgowa firmy' }, { status: 403 })
  const db = createServiceRoleClient()
  const { data, error } = await allRows(
    db
      .from('missing_requests')
      .select(
        'id, company_id, month, kind, description, amount, op_date, counterparty, bank_tx_id, status, client_note, created_at, sent_at, resolved_at',
      )
      .eq('company_id', companyId)
      .eq('month', month)
      .eq('status', 'open')
      .order('created_at'),
  )
  if (error)
    return NextResponse.json({ error: safeErrorText(error.message) }, { status: safeErrorStatus(error.message) })
  const items = (data ?? []) as MissingItem[]
  if (!items.length) return NextResponse.json({ error: 'Lista braków jest pusta' }, { status: 400 })
  const label = monthLabelPl(`${month}-01`)
  const msg = missingMessage(items, label)
  // Ten sam temat do firmy najwyżej raz na 7 dni (ochrona przed spamem) – dopisujemy dzień wysyłki
  const day = todayInCountry().slice(5, 10).split('-').reverse().join('.')
  try {
    const res = await sendBroadcast(
      u.user,
      {
        subject: `${msg.subject} (stan na ${day})`,
        body: msg.body,
        companyIds: [companyId],
        roles: DEFAULT_BROADCAST_ROLES,
        sendEmail: true,
      },
      [],
    )
    if (res.skippedDuplicate.length)
      return NextResponse.json({ error: 'Lista za ten miesiąc poszła już dziś do klienta' }, { status: 409 })
    if (res.noRecipients.length)
      return NextResponse.json({ error: 'Firma nie ma właściciela ani administratora w aplikacji' }, { status: 400 })
    if (!res.sent) return NextResponse.json({ error: 'Nie udało się wysłać listy' }, { status: 500 })
    await db
      .from('missing_requests')
      .update({ sent_at: new Date().toISOString() })
      .in(
        'id',
        items.map(i => i.id),
      )
    return NextResponse.json({ ok: true, count: items.length, emails: res.emails })
  } catch (e) {
    return NextResponse.json(
      { error: safeErrorText((e as Error).message) },
      { status: safeErrorStatus((e as Error).message) },
    )
  }
}
