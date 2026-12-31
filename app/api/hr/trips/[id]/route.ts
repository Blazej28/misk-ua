import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireHrAccess } from '@/lib/hr/access'
import { migration160Error } from '@/lib/db-missing-160'
import { closeTripRefunds } from '@/lib/hr/trips/store'
import { todayInCountry } from '@/lib/today'

export const dynamic = 'force-dynamic'

/** PATCH { action: 'paid' | 'unpaid' } · DELETE – usuwa szkic delegacji. */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: trip, error } = await supabase
    .from('business_trips')
    .select('id, company_id')
    .eq('id', id)
    .maybeSingle()
  if (error) return migration160Error(error)!
  if (!trip) return NextResponse.json({ error: 'Відрядження не знайдено' }, { status: 404 })
  const auth = await requireHrAccess(trip.company_id, { write: true })
  if (auth.error) return auth.error
  const body = (await request.json().catch(() => ({}))) as { action?: string }
  const patch =
    body.action === 'paid' ? { status: 'paid', paid_at: todayInCountry() } : { status: 'settled', paid_at: null }
  const { error: e2 } = await supabase.from('business_trips').update(patch).eq('id', id)
  if (e2) return migration160Error(e2)!
  // bilety i hotele zapłacone przez pracownika zwracamy w delegacji – w Zestawieniu zwrotów oznaczają się same
  await closeTripRefunds(supabase, trip.company_id, id, body.action === 'paid').catch(() => null)
  return NextResponse.json({ ok: true })
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = createServiceRoleClient()
  const { data: trip, error } = await supabase
    .from('business_trips')
    .select('id, company_id, status')
    .eq('id', id)
    .maybeSingle()
  if (error) return migration160Error(error)!
  if (!trip) return NextResponse.json({ error: 'Відрядження не знайдено' }, { status: 404 })
  const auth = await requireHrAccess(trip.company_id, { write: true })
  if (auth.error) return auth.error
  if (trip.status === 'paid')
    return NextResponse.json({ error: 'Виплачене відрядження не можна видалити' }, { status: 409 })
  const { error: e2 } = await supabase.from('business_trips').delete().eq('id', id)
  if (e2) return migration160Error(e2)!
  return NextResponse.json({ ok: true })
}
