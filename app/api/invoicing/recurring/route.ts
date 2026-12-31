import { rowsIn } from '@/lib/supabase/fetch-all'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { guardCompany, dbError } from '@/lib/invoicing/api-guard'
import { openConflicts } from '@/lib/invoicing/service-periods'
import { isScheduleTaken, SCHEDULE_TAKEN, scheduleFields, usageCompanyError } from './shared'

export const dynamic = 'force-dynamic'

/** GET /api/invoicing/recurring?company_id=… — harmonogramy faktur cyklicznych. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompany(companyId, undefined, undefined, 'recurring')
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('recurring_invoices')
    .select('*')
    .eq('company_id', companyId!)
    .order('active', { ascending: false })
    .order('next_run')
  if (error) return dbError(error.message)
  const ids = [
    ...new Set((data ?? []).flatMap(r => [r.template_invoice_id, r.last_invoice_id]).filter(Boolean)),
  ] as string[]
  const { data: invs, error: invErr } = await rowsIn(ids, part =>
    supabase.from('sales_invoices').select('id, number, buyer_name, gross_total, currency').in('id', part),
  )
  if (invErr) return dbError(invErr.message)
  const byId = new Map((invs ?? []).map(i => [i.id, i]))
  const cids = [
    ...new Set((data ?? []).flatMap(r => [r.usage_company_id, r.buyer_company_id]).filter(Boolean)),
  ] as string[]
  const { data: comps, error: compErr } = await rowsIn(cids, part =>
    supabase.from('companies').select('id, name').in('id', part),
  )
  if (compErr) return dbError(compErr.message)
  const compById = new Map((comps ?? []).map(c => [c.id, c]))
  const conflicts = await openConflicts((data ?? []) as { id: string; next_run: string }[])
  return NextResponse.json({
    schedules: (data ?? []).map(r => ({
      ...r,
      usage_company: compById.get(r.usage_company_id) ?? null,
      buyer_company: r.buyer_company_id ? (compById.get(r.buyer_company_id) ?? null) : null,
      template: byId.get(r.template_invoice_id) ?? null,
      last_invoice: byId.get(r.last_invoice_id) ?? null,
      conflict: conflicts[r.id] ?? null,
    })),
  })
}

/** POST /api/invoicing/recurring — nowy harmonogram z faktury wzorcowej (body: { invoice_id, ...ustawienia }). */
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const supabase = createServiceRoleClient()
  const { data: inv } = await supabase
    .from('sales_invoices')
    .select('id, company_id, kind, status, number, buyer_name, issue_date, due_date')
    .eq('id', String(body.invoice_id ?? ''))
    .maybeSingle()
  if (!inv) return NextResponse.json({ error: 'Nie znaleziono faktury wzorcowej' }, { status: 404 })
  const g = await guardCompany(inv.company_id, 'invoices', undefined, 'recurring', true)
  if (g.error) return g.error
  if (inv.kind !== 'VAT')
    return NextResponse.json({ error: 'Cyklicznie można powielać zwykłą fakturę VAT' }, { status: 400 })
  const f = scheduleFields(body)
  if ('error' in f) return NextResponse.json({ error: f.error }, { status: 400 })
  const ue = await usageCompanyError(f)
  if (ue) return NextResponse.json({ error: ue }, { status: 403 })
  const { data, error } = await supabase
    .from('recurring_invoices')
    .insert({
      ...f,
      company_id: inv.company_id,
      template_invoice_id: inv.id,
      name: f.name ?? `${inv.buyer_name ?? 'Faktura'} (${inv.number ?? 'szkic'})`,
      created_by: g.user.id,
    })
    .select()
    .single()
  if (isScheduleTaken(error)) return NextResponse.json({ error: SCHEDULE_TAKEN }, { status: 409 })
  if (error) return dbError(error.message)
  return NextResponse.json({ schedule: data })
}
