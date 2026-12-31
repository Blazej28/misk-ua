import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { billingCompany, BILLING_COMPANY_SETTING } from '@/lib/billing/seller'
import { getPricing, getUsage, isMonth, usageLines, USAGE_ITEMS, type UsageCounts } from '@/lib/billing/usage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'

const SETTING = BILLING_COMPANY_SETTING

/**
 * GET /api/billing/overview?month=YYYY-MM (superadmin i obsługa programu)
 * Wystawca (Goldfish), jego cennik i zużycie wszystkich firm w miesiącu z szacowaną kwotą
 * oraz informacją, czy firma ma już fakturę cykliczną z doliczaniem zużycia.
 */
export async function GET(request: NextRequest) {
  const u = await requireServiceAccess()
  if (u.error) return u.error
  const month = request.nextUrl.searchParams.get('month') ?? new Date().toISOString().slice(0, 7)
  if (!isMonth(month)) return apiError(400, 'invalid_month')
  const supabase = createServiceRoleClient()
  const seller = await billingCompany()
  const pricing = seller ? await getPricing(seller.id) : null

  const { data: companies, error } = await allRows(
    supabase.from('companies').select('id, name, nip, status').is('deleted_at', null).order('name'),
  )
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })

  const { data: schedules } = seller
    ? await allRows(
        supabase
          .from('recurring_invoices')
          .select('id, name, active, next_run, usage_company_id, usage_items')
          .eq('company_id', seller.id)
          .not('usage_company_id', 'is', null),
      )
    : { data: [] }
  const byCompany = new Map<
    string,
    { id: string; name: string; active: boolean; next_run: string; usage_items: string[] }
  >()
  for (const s of schedules ?? []) if (s.usage_company_id) byCompany.set(s.usage_company_id, s)

  const rows: {
    company: { id: string; name: string; nip: string | null }
    usage: UsageCounts
    amount: number | null
    schedule: { id: string; name: string; active: boolean; next_run: string } | null
  }[] = []
  const list = companies ?? []
  for (let i = 0; i < list.length; i += 8) {
    const chunk = await Promise.all(
      list.slice(i, i + 8).map(async c => {
        const usage = await getUsage(c.id, month)
        const sched = byCompany.get(c.id) ?? null
        const items = sched ? (sched.usage_items as (typeof USAGE_ITEMS)[number][]) : [...USAGE_ITEMS]
        const amount = pricing
          ? Math.round(
              usageLines(items, usage, pricing, month).reduce((a, l) => a + l.quantity * l.unit_price, 0) * 100,
            ) / 100
          : null
        return {
          company: { id: c.id, name: c.name, nip: c.nip },
          usage,
          amount,
          schedule: sched ? { id: sched.id, name: sched.name, active: sched.active, next_run: sched.next_run } : null,
        }
      }),
    )
    rows.push(...chunk)
  }
  return NextResponse.json({ month, seller, pricing, rows }, { headers: { 'Cache-Control': 'no-store' } })
}

/** PUT /api/billing/overview { billing_company_id } → zmiana firmy wystawiającej faktury za aplikację. */
export async function PUT(request: NextRequest) {
  const u = await requireServiceAccess()
  if (u.error) return u.error
  const body = (await request.json().catch(() => ({}))) as { billing_company_id?: unknown }
  const id = typeof body.billing_company_id === 'string' ? body.billing_company_id : ''
  const supabase = createServiceRoleClient()
  const { data: c } = await supabase.from('companies').select('id').eq('id', id).is('deleted_at', null).maybeSingle()
  if (!c) return apiError(404, 'company_not_found')
  const { data: existing } = await supabase.from('system_settings').select('id').eq('key', SETTING).maybeSingle()
  const { error } = existing
    ? await supabase
        .from('system_settings')
        .update({ value: id, updated_at: new Date().toISOString() })
        .eq('key', SETTING)
    : await supabase
        .from('system_settings')
        .insert({ key: SETTING, value: id, description: 'Firma wystawiająca faktury za korzystanie z aplikacji' })
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ ok: true })
}
