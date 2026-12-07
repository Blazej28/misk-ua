import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireAccountantPanel } from '@/lib/auth/company-access'
import { officeContext } from '@/lib/office/time-server'
import { countsByCompany, documentsTotal } from '@/lib/office/counters-core'
import { currentMonth, monthRange, shiftMonth } from '@/lib/months'
import { buildServiceDraft, draftNet, hours, periodLabel } from '@/lib/office/office-service-draft-core'
import type { ServiceItem } from '@/lib/invoicing/recurring'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const err = (status: number, error: string) => NextResponse.json({ error }, { status, headers: NO_STORE })

/**
 * GET /api/office/invoicing/draft?office=<firma biura>&client=<firma klienta>&month=YYYY-MM
 * Pozycje faktury biura dla klienta za miesiąc (domyślnie poprzedni): z cennika klienta (faktura cykliczna biura),
 * a bez cennika z opłaty miesięcznej albo liczby dokumentów, plus dodatkowy czas pracy i spotkania.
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
  const { from, to } = monthRange(month)
  const [sched, settings, counters, entries, auto] = await Promise.all([
    supabase
      .from('recurring_invoices')
      .select('id, active, service_items')
      .eq('company_id', requested)
      .eq('buyer_company_id', client)
      .is('template_invoice_id', null)
      .order('active', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(5),
    supabase.from('office_client_settings').select('monthly_fee').eq('company_id', client).maybeSingle(),
    supabase.rpc('office_document_counters', { company_ids: [client], d_from: from, d_to: to }),
    supabase.from('office_time_entries').select('minutes, source').eq('company_id', client).gte('work_date', from).lte('work_date', to).in('source', ['manual', 'phone', 'timer', 'meeting']).limit(10000),
    supabase.from('office_time_auto').select('seconds').eq('company_id', client).gte('work_date', from).lte('work_date', to).limit(5000),
  ])
  if (sched.error) return err(500, sched.error.message)
  if (counters.error) return err(500, counters.error.message)
  const schedule = (sched.data ?? []).find(s => Array.isArray(s.service_items) && s.service_items.length) ?? null
  const documents = documentsTotal(countsByCompany([client], (counters.data ?? []) as { company_id: string; counter: string; n: number }[])[client])
  let extra = 0
  let meet = 0
  for (const e of entries.data ?? []) {
    if (e.source === 'meeting') meet += Number(e.minutes) || 0
    else extra += Number(e.minutes) || 0
  }
  const measured = { documents, extra_time: hours(extra), meetings: hours(meet) }
  const fee = settings.data?.monthly_fee == null ? null : Number(settings.data.monthly_fee)
  const items = buildServiceDraft({ items: schedule ? (schedule.service_items as ServiceItem[]) : null, monthlyFee: fee, measured, period: periodLabel(month), defaultVat: '23' })
  const autoSeconds = (auto.data ?? []).reduce((a, r) => a + (Number(r.seconds) || 0), 0)
  return NextResponse.json(
    {
      month,
      period: periodLabel(month),
      price_list: schedule ? { id: schedule.id, active: !!schedule.active } : null,
      monthly_fee: fee,
      documents,
      extra_hours: measured.extra_time,
      meeting_hours: measured.meetings,
      auto_minutes: Math.round(autoSeconds / 60),
      items,
      net: draftNet(items),
    },
    { headers: NO_STORE },
  )
}
