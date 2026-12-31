import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { migration160Error } from '@/lib/db-missing-160'
import { cleanItems, nextHandoverNumber } from '@/lib/office/handover'
import { allRows } from '@/lib/supabase/fetch-all'

export const dynamic = 'force-dynamic'
const str = (v: unknown, n = 300) => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** GET ?companyId – protokoły przekazania dokumentów firmy (widzi klient i biuro). */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const g = await requireCompanyAccess(companyId, { view: 'documents' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const [{ data, error }, { count }] = await Promise.all([
    allRows(
      supabase
        .from('document_handovers')
        .select('*')
        .eq('company_id', companyId!)
        .order('handover_date', { ascending: false }),
    ),
    supabase.from('employees').select('id', { count: 'exact', head: true }).eq('company_id', companyId!),
  ])
  if (error) return migration160Error(error)!
  return NextResponse.json(
    { handovers: data ?? [], hasEmployees: (count ?? 0) > 0 },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST { company_id, id?, direction, handover_date, ... , items } – zapis szkicu protokołu. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(b.company_id ?? '')
  const g = await requireCompanyAccess(companyId, { view: 'documents', write: true })
  if (g.error) return g.error
  const date = str(b.handover_date, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: 'Podaj datę przekazania' }, { status: 400 })
  const items = cleanItems(b.items)
  if (!items.some(i => i.included))
    return NextResponse.json({ error: 'Zaznacz co najmniej jeden dokument' }, { status: 400 })
  const row = {
    company_id: companyId,
    direction: b.direction === 'to_client' ? 'to_client' : 'to_office',
    handover_date: date,
    period_from: str(b.period_from, 20) || null,
    period_to: str(b.period_to, 20) || null,
    office_name: str(b.office_name, 300) || null,
    office_person: str(b.office_person, 200) || null,
    client_person: str(b.client_person, 200) || null,
    items,
    notes: str(b.notes, 3000) || null,
    updated_at: new Date().toISOString(),
  }
  const supabase = createServiceRoleClient()
  const id = str(b.id, 40)
  if (id) {
    const { data: cur, error: e0 } = await supabase
      .from('document_handovers')
      .select('status')
      .eq('id', id)
      .eq('company_id', companyId)
      .maybeSingle()
    if (e0) return migration160Error(e0)!
    if (!cur) return apiError(404, 'protocol_not_found')
    if (cur.status === 'confirmed')
      return NextResponse.json({ error: 'Potwierdzonego protokołu nie można zmienić' }, { status: 409 })
    const { error } = await supabase.from('document_handovers').update(row).eq('id', id)
    if (error) return migration160Error(error)!
    return NextResponse.json({ id })
  }
  const { data: nums, error: e1 } = await supabase
    .from('document_handovers')
    .select('number')
    .eq('company_id', companyId)
  if (e1) return migration160Error(e1)!
  const number = nextHandoverNumber(
    (nums ?? []).map(n => n.number as string),
    Number(date.slice(0, 4)),
  )
  const { data, error } = await supabase
    .from('document_handovers')
    .insert({ ...row, number, created_by: g.access.user.id })
    .select('id')
    .single()
  if (error) return migration160Error(error)!
  return NextResponse.json({ id: data.id, number })
}
