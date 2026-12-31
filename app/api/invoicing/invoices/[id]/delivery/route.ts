import { NextRequest, NextResponse } from 'next/server'
import { APP_TIME_ZONE } from '@/lib/country'
import { apiError } from '@/lib/http/api-errors'
import { dbError, guardCompany } from '@/lib/invoicing/api-guard'
import { paidOrders } from '@/lib/invoicing/delivered-orders'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { loadInvoice } from '../shared'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const realDate = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  !isNaN(Date.parse(v)) &&
  new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v

const order = async (inv: { id: string; company_id: string }) =>
  (await paidOrders(inv.company_id, true, { rates: false })).find(x => x.advanceIds.includes(inv.id)) ?? null

/** GET – czy faktura zaliczkowa należy do zamówienia opłaconego w całości i jaki dzień wydania wpisano. */
export async function GET(_request: NextRequest, { params }: Ctx) {
  const inv = await loadInvoice((await params).id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id)
  if (g.error) return g.error
  try {
    const o = await order(inv)
    return NextResponse.json({ paid_in_full: !!o, numbers: o?.numbers ?? null, date: o?.date ?? null })
  } catch (e) {
    return dbError((e as Error).message)
  }
}

/** POST { date: RRRR-MM-DD | null } – dzień wydania towaru: wtedy całe zamówienie staje się przychodem. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const inv = await loadInvoice((await params).id)
  if (!inv) return apiError(404, 'invoice_not_found')
  const g = await guardCompany(inv.company_id, 'invoices', undefined, undefined, true)
  if (g.error) return g.error
  const { date } = (await request.json().catch(() => ({}))) as { date?: unknown }
  if (date !== null && (!realDate(date) || date < '2000')) return apiError(400, 'invalid_date')
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: APP_TIME_ZONE })
  if (date && date > today)
    return NextResponse.json({ error: 'Wpisz dzień, w którym towar został już wydany' }, { status: 400 })
  try {
    const o = await order(inv)
    if (!o)
      return NextResponse.json(
        { error: 'Zaliczki nie pokrywają całego zamówienia albo jest już faktura końcowa' },
        { status: 409 },
      )
    const { error } = await createServiceRoleClient()
      .from('kpir_overrides')
      .upsert(
        o.advanceIds.map(id => ({
          company_id: inv.company_id,
          source_key: `sale:${id}`,
          ryczalt_revenue_date: date,
          updated_at: new Date().toISOString(),
          updated_by: g.user.id,
        })),
        { onConflict: 'company_id,source_key' },
      )
    if (error) return dbError(error.message)
  } catch (e) {
    return dbError((e as Error).message)
  }
  return NextResponse.json({ ok: true })
}
