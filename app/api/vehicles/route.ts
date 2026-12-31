import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireCompanyAccess } from '@/lib/auth/company-access'
import { cleanVehicleInput } from '@/lib/vehicles/input'
import {
  consumption,
  inspectionState,
  lastOdometer,
  oilStatus,
  type Vehicle,
  type VehicleEvent,
} from '@/lib/vehicles/core'
import { vehicleCosts } from '@/lib/vehicles/costs'
import { syncPolicyVehicles } from '@/lib/vehicles/policy-match'
import { todayInPoland } from '@/lib/insurance/reminders'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'
import { allRows, rowsIn } from '@/lib/supabase/fetch-all'

/** GET /api/vehicles?company_id=… — auta firmy z przebiegiem, spalaniem, kosztami w tym roku, olejem i przeglądem. */
export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams
  const companyId = sp.get('company_id')
  const g = await requireCompanyAccess(companyId, { view: 'documents', module: 'vehicles' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const withArchived = sp.get('archived') === '1'
  let q = supabase.from('vehicles').select('*').eq('company_id', companyId!).order('registration')
  if (!withArchived) q = q.is('archived_at', null)
  const { data: vs, error } = await q
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  const vehicles = (vs ?? []) as Vehicle[]
  const ids = vehicles.map(v => v.id)
  const year = todayInPoland().slice(0, 4)
  const range = { from: `${year}-01-01`, to: `${year}-12-31` }
  const [evs, ks, docs, pols, unassigned, splitKs] = ids.length
    ? await Promise.all([
        // Wszystkie strony (max-rows 1000): przy ponad 1000 tankowań część aut miała przebieg i koszty 0
        rowsIn(ids, part => supabase.from('vehicle_events').select('*').in('vehicle_id', part)),
        rowsIn(ids, part =>
          supabase
            .from('ksef_imported_invoices')
            .select('id, vehicle_id, issue_date, seller_name, invoice_number, gross_amount, currency, car_split')
            .in('vehicle_id', part),
        ),
        rowsIn(ids, part =>
          supabase
            .from('documents')
            .select('id, vehicle_id, doc_date, created_at, file_name, counterparty, amount, currency')
            .in('vehicle_id', part),
        ),
        supabase
          .from('insurance_policies')
          .select('id, vehicle_id, start_date, policy_number, insurer_name, premium_amount')
          .in('vehicle_id', ids),
        supabase
          .from('vehicle_events')
          .select('*')
          .eq('company_id', companyId!)
          .is('vehicle_id', null)
          .order('created_at', { ascending: false })
          .limit(50),
        // Faktury podzielone na kilka aut: każde auto dostaje swoją część
        allRows(
          supabase
            .from('ksef_imported_invoices')
            .select('id, vehicle_id, issue_date, seller_name, invoice_number, gross_amount, currency, car_split')
            .eq('company_id', companyId!)
            .is('vehicle_id', null)
            .not('car_split', 'is', null)
            .gte('issue_date', range.from)
            .lte('issue_date', range.to)
            .order('id'),
        ),
      ])
    : [
        { data: [] },
        { data: [] },
        { data: [] },
        { data: [] },
        await supabase
          .from('vehicle_events')
          .select('*')
          .eq('company_id', companyId!)
          .is('vehicle_id', null)
          .order('created_at', { ascending: false })
          .limit(50),
        { data: [] },
      ]
  const by = <T extends { vehicle_id: string | null }>(rows: T[] | null | undefined, id: string) =>
    (rows ?? []).filter(r => r.vehicle_id === id)
  const today = todayInPoland()
  const list = vehicles.map(v => {
    const events = by((evs.data ?? []) as VehicleEvent[], v.id)
    const odo = lastOdometer(v, events)
    const c = consumption(events)
    const costs = vehicleCosts(
      {
        events,
        vehicleId: v.id,
        ksef: [...by(ks.data as never[], v.id), ...((splitKs.data ?? []) as never[])],
        documents: by(docs.data as never[], v.id),
        policies: by(pols.data as never[], v.id),
      },
      range,
    )
    return {
      ...v,
      lastOdometer: odo,
      averageConsumption: c.average,
      lastConsumption: c.points.at(-1)?.per100 ?? null,
      costsYear: costs.total,
      costTotals: costs.totals,
      oil: oilStatus(v, odo, today),
      inspection: inspectionState(v.inspection_due_date, today),
      drafts: events.filter(e => e.status === 'draft').length,
      lastEventDate:
        events
          .map(e => e.event_date)
          .sort()
          .at(-1) ?? null,
    }
  })
  return NextResponse.json({ vehicles: list, unassigned: unassigned.data ?? [], year })
}

/** POST /api/vehicles — nowe auto. */
export async function POST(request: NextRequest) {
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await requireCompanyAccess(companyId, { permission: 'fleet', module: 'vehicles', write: true })
  if (g.error) return g.error
  const { fields, error: invalid } = cleanVehicleInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('vehicles')
    .insert({ ...fields, company_id: companyId, created_by: g.access.user.id })
    .select('*')
    .single()
  if (error) {
    if (error.code === '23505') return NextResponse.json({ error: 'To auto jest już w kartotece' }, { status: 400 })
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
  // Polisy z tym numerem rejestracyjnym / VIN od razu przypisane do auta
  await syncPolicyVehicles(companyId!).catch(e => console.error('[vehicles] przypisanie polis', e))
  return NextResponse.json({ vehicle: data })
}
