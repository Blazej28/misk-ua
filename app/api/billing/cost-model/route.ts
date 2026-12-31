import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireServiceAccess } from '@/lib/service-panel/access'
import { billingCompany } from '@/lib/billing/seller'
import { cleanCostModel, DEFAULT_COST_MODEL, type Volumes } from '@/lib/billing/cost-model'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

const SETTING = 'billing_cost_model'
const DAYS = 90

const missing = (m: string) => /does not exist|Could not find the table|schema cache/i.test(m)

/** Średnie miesięczne zużycie wszystkich firm (bez wystawcy) z ostatnich 90 dni. */
async function averageVolumes(sellerId: string | null): Promise<Volumes> {
  const supabase = createServiceRoleClient()
  const from = new Date(Date.now() - DAYS * 86400000).toISOString()
  const fromDate = from.slice(0, 10)
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => {
    const { count: c, error } = await q
    if (error && !missing(error.message)) throw new Error(error.message)
    return c ?? 0
  }
  const tokens = async (table: 'ai_assistant_usage' | 'ai_token_usage') => {
    let sum = 0
    for (let offset = 0; ; offset += 1000) {
      let q = supabase.from(table).select('input_tokens, output_tokens').gte('created_at', from)
      if (sellerId) q = q.neq('company_id', sellerId)
      const { data, error } = await q.order('id').range(offset, offset + 999)
      if (error) {
        if (missing(error.message)) break
        throw new Error(error.message)
      }
      for (const r of data ?? []) sum += Number(r.input_tokens ?? 0) + Number(r.output_tokens ?? 0)
      if (!data || data.length < 1000) break
    }
    return sum
  }

  let sales = supabase
    .from('sales_invoices')
    .select('id', { count: 'exact', head: true })
    .neq('status', 'draft')
    .neq('kind', 'PRO')
    .gte('issue_date', fromDate)
  let costs = supabase
    .from('ksef_imported_invoices')
    .select('id', { count: 'exact', head: true })
    .gte('issue_date', fromDate)
  const wa = (direction: 'incoming' | 'outgoing') => {
    let q = supabase
      .from('whatsapp_messages')
      .select('id', { count: 'exact', head: true })
      .eq('direction', direction)
      .gte('created_at', from)
    if (sellerId) q = q.neq('company_id', sellerId)
    return q
  }
  if (sellerId) {
    sales = sales.neq('company_id', sellerId)
    costs = costs.neq('company_id', sellerId)
  }

  const [salesN, cost, waIn, waOut, t1, t2] = await Promise.all([
    count(sales),
    count(costs),
    count(wa('incoming')),
    count(wa('outgoing')),
    tokens('ai_assistant_usage'),
    tokens('ai_token_usage'),
  ])
  const perMonth = (n: number) => Math.round((n * 30) / DAYS)
  return {
    sales_invoice: perMonth(salesN),
    cost_invoice: perMonth(cost),
    whatsapp_in: perMonth(waIn),
    whatsapp_out: perMonth(waOut),
    ai_1k_tokens: Math.round((t1 + t2) / 1000 / (DAYS / 30)),
  }
}

/** GET /api/billing/cost-model → zapisany model kosztów i średnie zużycie (superadmin i obsługa programu). */
export async function GET() {
  const u = await requireServiceAccess()
  if (u.error) return u.error
  try {
    const supabase = createServiceRoleClient()
    const seller = await billingCompany()
    const [{ data: s }, volumes] = await Promise.all([
      supabase.from('system_settings').select('value, updated_at').eq('key', SETTING).maybeSingle(),
      averageVolumes(seller?.id ?? null),
    ])
    let saved: unknown = null
    try {
      saved = s?.value ? JSON.parse(s.value) : null
    } catch {
      saved = null
    }
    return NextResponse.json(
      {
        model: saved ? cleanCostModel(saved) : DEFAULT_COST_MODEL,
        saved_at: saved ? (s?.updated_at ?? null) : null,
        volumes,
        days: DAYS,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (e) {
    return NextResponse.json({ error: safeErrorText(e) }, { status: safeErrorStatus(e) })
  }
}

/** PUT /api/billing/cost-model { ...model } → zapis założeń kalkulatora (nie zmienia cennika). */
export async function PUT(request: NextRequest) {
  const u = await requireServiceAccess()
  if (u.error) return u.error
  const model = cleanCostModel(await request.json().catch(() => ({})))
  const supabase = createServiceRoleClient()
  const value = JSON.stringify(model)
  const { data: existing } = await supabase.from('system_settings').select('id').eq('key', SETTING).maybeSingle()
  const { error } = existing
    ? await supabase.from('system_settings').update({ value, updated_at: new Date().toISOString() }).eq('key', SETTING)
    : await supabase
        .from('system_settings')
        .insert({ key: SETTING, value, description: 'Założenia kalkulatora cennika zużycia' })
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ model })
}
