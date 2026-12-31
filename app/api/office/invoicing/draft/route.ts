import { DEFAULT_VAT } from '@/lib/invoicing/home-currency'
import { safeErrorText } from '@/lib/security/safe-error'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { officeContext } from '@/lib/office/time-server'
import { officeRows, officeView } from '@/lib/office/office-rows'
import { measureClientDetailed } from '@/lib/invoicing/service-measure'
import { currentMonth, monthLabelLower, shiftMonth } from '@/lib/months'
import { buildServiceDraft, draftNet } from '@/lib/office/office-service-draft-core'
import type { ServiceItem } from '@/lib/invoicing/recurring'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) =>
  NextResponse.json({ error: safeErrorText(error) }, { status, headers: NO_STORE })

/**
 * GET /api/office/invoicing/draft?office=<firma biura>&client=<firma klienta>&month=YYYY-MM
 * Pozycje faktury biura dla klienta za miesiąc (domyślnie poprzedni): z cennika klienta (faktura cykliczna biura),
 * a bez cennika z opłaty miesięcznej albo liczby dokumentów, plus dodatkowy czas pracy, spotkania i zatwierdzony
 * czas z licznika.
 */
export async function GET(request: NextRequest) {
  const u = await requireAccountantPanel()
  if (u.error) return u.error
  const sp = request.nextUrl.searchParams
  const requested = sp.get('office')
  const client = sp.get('client') ?? ''
  if (!requested) return err(400, 'Виберіть компанію бюро')
  if (!client || client === requested) return err(400, 'Бюро не виставляє рахунок само собі')
  if (u.scope !== null && !u.scope.includes(client)) return err(403, 'Немає доступу до компанії клієнта')
  const ctx = await officeContext(u.user, u.scope, requested)
  if (ctx.office !== requested) return err(403, 'Рахунки бюро виставляє Власник або Адміністратор компанії бюро')
  const m = sp.get('month')
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : shiftMonth(currentMonth(), -1)

  const supabase = createServiceRoleClient()
  const [sched, settings] = await Promise.all([
    supabase
      .from('recurring_invoices')
      .select('id, active, service_items, service_price_mode')
      .eq('company_id', requested)
      .eq('buyer_company_id', client)
      .is('template_invoice_id', null)
      .order('active', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(5),
    supabase
      .from('office_client_settings')
      .select('monthly_fee, office_key, updated_by, updated_at')
      .eq('company_id', client),
  ])
  if (sched.error) return err(500, sched.error.message)
  if (settings.error) return err(500, settings.error.message)
  // Klient dwóch biur: opłata tego biura, które wystawia fakturę
  const [mine] = await officeRows(
    await officeView(u.user.id, u.scope ?? [client], { requested, all: u.scope === null }),
    settings.data,
    () => client,
  )
  const schedule = (sched.data ?? []).find(s => Array.isArray(s.service_items) && s.service_items.length) ?? null
  let measured
  let time
  let approved
  let pending
  try {
    ;({ measured, time, approved, pending } = await measureClientDetailed(client, [month], requested))
  } catch (e) {
    return err(500, (e as Error).message)
  }
  const fee = mine?.monthly_fee == null ? null : Number(mine.monthly_fee)
  const items = buildServiceDraft({
    items: schedule ? (schedule.service_items as ServiceItem[]) : null,
    monthlyFee: fee,
    measured,
    period: monthLabelLower(month),
    defaultVat: DEFAULT_VAT,
  })
  return NextResponse.json(
    {
      month,
      period: monthLabelLower(month),
      price_list: schedule ? { id: schedule.id, active: !!schedule.active } : null,
      // Ceny z cennika klienta: netto albo brutto (kwota z opłaty miesięcznej jest netto)
      price_mode: schedule?.service_price_mode === 'gross' ? 'gross' : 'net',
      monthly_fee: fee,
      documents: Number(measured.documents ?? 0),
      extra_hours: Number(measured.extra_time ?? 0),
      meeting_hours: Number(measured.meetings ?? 0),
      auto_minutes: Math.round(time.autoSeconds / 60),
      approved_minutes: approved,
      approval_pending: pending.length > 0,
      can_approve: ctx.owner,
      unassigned_minutes: time.unassigned,
      items,
      net: draftNet(items),
    },
    { headers: NO_STORE },
  )
}
