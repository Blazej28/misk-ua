import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { migration160Error } from '@/lib/db-missing-160'
import { settleTrip } from '@/lib/hr/trips/core'
import { DT, str, tripInput } from '@/lib/hr/trips/input'

export const dynamic = 'force-dynamic'

/** GET ?companyId – delegacje firmy. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('companyId')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const supabase = createServiceRoleClient()
  const [{ data, error }, { data: employees }] = await Promise.all([
    supabase.from('business_trips').select('*').eq('company_id', companyId!).order('start_at', { ascending: false }).limit(300),
    supabase.from('employees').select('id, first_name, last_name, status').eq('company_id', companyId!).order('last_name'),
  ])
  if (error) return migration160Error(error)!
  return NextResponse.json({ trips: data ?? [], employees: employees ?? [] }, { headers: { 'Cache-Control': 'no-store' } })
}

/** POST { company_id, id?, ...delegacja } – zapis (nowa albo zmiana) z przeliczeniem. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = String(b.company_id ?? '')
  const auth = await requireHrAccess(companyId)
  if (auth.error) return auth.error
  const input = tripInput(b)
  if (!DT.test(input.start) || !DT.test(input.end)) return NextResponse.json({ error: 'Podaj datę i godzinę wyjazdu i powrotu' }, { status: 400 })
  const person = str(b.person_name, 200)
  const purpose = str(b.purpose, 300)
  const destination = str(b.destination, 200)
  if (!person || !purpose || !destination) return NextResponse.json({ error: 'Podaj osobę, cel i miejsce podróży' }, { status: 400 })
  const result = settleTrip(input)
  if (!(result.hours > 0)) return NextResponse.json({ error: result.warnings[0] }, { status: 400 })
  const row = {
    company_id: companyId,
    employee_id: str(b.employee_id, 40) || null,
    person_name: person,
    purpose,
    destination,
    country: input.country,
    start_at: input.start + ':00',
    end_at: input.end + ':00',
    transport: str(b.transport, 100) || null,
    meals: { ...input.meals, lumpNights: input.lumpNights, hotelAmount: input.hotelAmount, hotelNights: input.hotelNights, localTransport: input.localTransport, rate: input.rate, mileage: input.mileage, start: input.start, end: input.end },
    costs: input.costs,
    advance: input.advancePln ?? 0,
    result,
    total: result.total,
    status: b.status === 'settled' ? 'settled' : 'draft',
    notes: str(b.notes, 2000) || null,
    updated_at: new Date().toISOString(),
  }
  const supabase = createServiceRoleClient()
  const id = str(b.id, 40)
  const q = id
    ? supabase.from('business_trips').update(row).eq('id', id).eq('company_id', companyId).select('id').single()
    : supabase.from('business_trips').insert({ ...row, created_by: auth.access.user.id }).select('id').single()
  const { data, error } = await q
  if (error) return migration160Error(error)!
  return NextResponse.json({ id: data.id, result })
}
