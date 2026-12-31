import { allRows } from '@/lib/supabase/fetch-all'
import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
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
import { loadLeases } from '@/lib/leases/server'
import { syncPolicyVehicles } from '@/lib/vehicles/policy-match'
import { todayInPoland } from '@/lib/insurance/reminders'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/vehicles/[id]?year=2026|all — auto, wpisy, spalanie i koszty (z fakturami, dokumentami i polisami). */
export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { view: 'documents', module: 'vehicles' })
  if (g.error) return g.error
  const supabase = createServiceRoleClient()
  const yearParam = new URL(request.url).searchParams.get('year') ?? todayInPoland().slice(0, 4)
  const range = /^\d{4}$/.test(yearParam) ? { from: `${yearParam}-01-01`, to: `${yearParam}-12-31` } : undefined
  const [v, evs, ks, splitKs, docs, pols, leases] = await Promise.all([
    supabase.from('vehicles').select('*').eq('id', id).single(),
    allRows(
      supabase
        .from('vehicle_events')
        .select('*')
        .eq('vehicle_id', id)
        .order('event_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ),
    supabase
      .from('ksef_imported_invoices')
      .select('id, issue_date, seller_name, invoice_number, gross_amount, currency, car_split')
      .eq('vehicle_id', id)
      .order('issue_date', { ascending: false }),
    // Faktury podzielone na kilka aut, z częścią dla tego auta
    allRows(
      supabase
        .from('ksef_imported_invoices')
        .select('id, issue_date, seller_name, invoice_number, gross_amount, currency, car_split')
        .is('vehicle_id', null)
        .contains('car_split', JSON.stringify([{ vehicle_id: id }]))
        .order('id'),
    ),
    supabase
      .from('documents')
      .select(
        'id, doc_date, created_at, file_name, original_file_name, document_type, counterparty, amount, currency, file_url',
      )
      .eq('vehicle_id', id)
      .order('created_at', { ascending: false }),
    supabase
      .from('insurance_policies')
      .select(
        'id, start_date, end_date, policy_number, policy_type, insurer_name, premium_amount, document_url, document_name, payment_confirmation_url, payment_confirmation_name',
      )
      .order('end_date', { ascending: false })
      .eq('vehicle_id', id),
    loadLeases({ vehicleId: id }, yearParam).catch(() => []),
  ])
  if (v.error || !v.data) return apiError(404, 'car_not_found')
  const vehicle = v.data as Vehicle
  const invoices = [...(ks.data ?? []), ...(splitKs.data ?? [])].sort((a, b) =>
    String(b.issue_date).localeCompare(String(a.issue_date)),
  )
  const events = (evs.data ?? []) as VehicleEvent[]
  const today = todayInPoland()
  const odo = lastOdometer(vehicle, events)
  return NextResponse.json({
    vehicle: { ...vehicle, lastOdometer: odo },
    events,
    consumption: consumption(events),
    oil: oilStatus(vehicle, odo, today),
    inspection: inspectionState(vehicle.inspection_due_date, today),
    costs: vehicleCosts(
      {
        events,
        vehicleId: id,
        ksef: invoices as never[],
        documents: (docs.data ?? []) as never[],
        policies: (pols.data ?? []) as never[],
        leaseInvoiceIds: new Set(leases.flatMap(l => l.invoices.map(i => i.id))),
      },
      range,
    ),
    policies: pols.data ?? [],
    leases,
    documents: docs.data ?? [],
    invoices,
    year: range ? yearParam : 'all',
  })
}

/** PATCH /api/vehicles/[id] — zmiana danych auta. Nowa data przeglądu / wymiana oleju zerują przypomnienia. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'fleet', module: 'vehicles', write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanVehicleInput(b, true)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  if ('archived' in b) fields.archived_at = b.archived ? new Date().toISOString() : null
  if ('inspection_due_date' in fields)
    Object.assign(fields, { inspection_reminder_month_sent_at: null, inspection_reminder_week_sent_at: null })
  if (
    'last_oil_change_km' in fields ||
    'last_oil_change_date' in fields ||
    'oil_interval_km' in fields ||
    'oil_interval_months' in fields
  )
    fields.oil_reminder_sent_at = null
  const supabase = createServiceRoleClient()
  const { data, error } = await supabase
    .from('vehicles')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('*')
    .single()
  if (error) {
    if (error.code === '23505')
      return NextResponse.json({ error: 'Auto o tym numerze jest już w kartotece' }, { status: 400 })
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  }
  // Polisy z tym numerem rejestracyjnym / VIN od razu przypisane do auta
  if (g.companyId) await syncPolicyVehicles(g.companyId).catch(e => console.error('[vehicles] przypisanie polis', e))
  return NextResponse.json({ vehicle: data })
}
