import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { hrRefsInCompany, requireHrAccess } from '@/lib/hr/access'
import { allRows } from '@/lib/supabase/fetch-all'
import { migration160Error } from '@/lib/db-missing-160'
import { settleTrip } from '@/lib/hr/trips/core'
import { DT, str, tripInput } from '@/lib/hr/trips/input'
import { itemTotals } from '@/lib/hr/trips/docs-core'
import { itemConflict, loadTripItems, resolveItems, saveTripItems } from '@/lib/hr/trips/store'

export const dynamic = 'force-dynamic'

/** GET ?companyId – delegacje firmy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [{ data, error }, { data: employees }, { data: workers }] = await Promise.all([
    supabase
      .from('business_trips')
      .select('*')
      .eq('company_id', companyId!)
      .order('start_at', { ascending: false })
      .limit(300),
    supabase
      .from('employees')
      .select('id, first_name, last_name, status')
      .eq('company_id', companyId!)
      .order('last_name'),
    // Kadry trzymają ludzi z list obecności w attendance_workers (nie w employees)
    allRows(
      supabase
        .from('attendance_workers')
        .select('id, first_name, last_name, active')
        .eq('company_id', companyId!)
        .order('last_name'),
    ),
  ])
  if (error) return migration160Error(error)!
  const items = await loadTripItems(
    supabase,
    companyId!,
    (data ?? []).map(t => t.id as string),
  )
  return NextResponse.json(
    {
      trips: (data ?? []).map(t => ({ ...t, items: items.get(t.id as string) ?? [] })),
      employees: employees ?? [],
      workers: (workers ?? []).filter(w => w.active !== false),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** POST { company_id, id?, ...delegacja } – zapis (nowa albo zmiana) z przeliczeniem. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(b.company_id ?? '')
  const auth = await requireHrAccess(companyId, { write: true })
  if (auth.error) return auth.error
  const input = tripInput(b)
  if (!DT.test(input.start) || !DT.test(input.end))
    return NextResponse.json({ error: 'Вкажіть дату й час вибуття та прибуття' }, { status: 400 })
  const person = str(b.person_name, 200)
  const purpose = str(b.purpose, 300)
  const destination = str(b.destination, 200)
  if (!person || !purpose || !destination)
    return NextResponse.json({ error: 'Вкажіть працівника, мету і місце відрядження' }, { status: 400 })
  const supabase = createServiceRoleClient()
  const id = str(b.id, 40)
  const items = Array.isArray(b.items) ? await resolveItems(supabase, companyId, b.items) : null
  if (items) {
    const conflict = await itemConflict(
      supabase,
      companyId,
      id || null,
      items.map(i => i.ref_id),
    )
    if (conflict) return NextResponse.json({ error: conflict }, { status: 409 })
  }
  // bez listy dokumentów (np. starsza karta) liczymy z tymi, które już są przypięte
  const docs = items ?? (id ? ((await loadTripItems(supabase, companyId, [id])).get(id) ?? []) : [])
  const result = settleTrip({ ...input, docs: itemTotals(docs) })
  if (!(result.hours > 0)) return NextResponse.json({ error: result.warnings[0] }, { status: 400 })
  const uuid = /^[0-9a-f-]{36}$/i
  const row = {
    company_id: companyId,
    employee_id: uuid.test(str(b.employee_id, 40)) ? str(b.employee_id, 40) : null,
    worker_id: uuid.test(str(b.worker_id, 40)) ? str(b.worker_id, 40) : null,
    person_name: person,
    purpose,
    destination,
    country: input.country,
    start_at: input.start + ':00',
    end_at: input.end + ':00',
    transport: str(b.transport, 100) || null,
    meals: {
      ...input.meals,
      dailyUah: input.dailyUah,
      dailyEur: input.dailyEur,
      hotelAmount: input.hotelAmount,
      hotelNights: input.hotelNights,
      rate: input.rate,
      start: input.start,
      end: input.end,
    },
    costs: input.costs,
    advance: input.advanceUah ?? 0,
    result,
    total: result.total,
    status: b.status === 'settled' ? 'settled' : 'draft',
    notes: str(b.notes, 2000) || null,
    updated_at: new Date().toISOString(),
  }
  // Osoba delegowana musi być z tej firmy (przegląd 15.12, B-06)
  if (!(await hrRefsInCompany(companyId, { employee_id: row.employee_id, worker_id: row.worker_id }))) {
    return NextResponse.json({ error: 'Вибрана особа не належить до цієї компанії' }, { status: 400 })
  }
  const q = id
    ? supabase.from('business_trips').update(row).eq('id', id).eq('company_id', companyId).select('id').single()
    : supabase
        .from('business_trips')
        .insert({ ...row, created_by: auth.access.user.id })
        .select('id')
        .single()
  const { data, error } = await q
  if (error) return migration160Error(error)!
  if (items) {
    const saved = await saveTripItems(supabase, {
      companyId,
      tripId: data.id as string,
      items,
      userId: auth.access.user.id,
    })
    if (!saved.ok) return NextResponse.json({ id: data.id, result, error: saved.error }, { status: 409 })
  }
  return NextResponse.json({ id: data.id, result })
}
