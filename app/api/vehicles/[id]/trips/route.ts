import { apiError } from '@/lib/http/api-errors'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { requireRowCompanyAccess } from '@/lib/auth/company-access'
import { todayInPoland } from '@/lib/insurance/reminders'
import {
  cleanTripInput,
  effectiveRate,
  isMonth,
  monthRange,
  shiftMonth,
  suggestOdometerEnd,
  suggestOdometerStart,
  summarizeMonth,
  type MileageVehicle,
  type Trip,
} from '@/lib/vehicles/mileage'
import { safeErrorStatus, safeErrorText } from '@/lib/security/safe-error'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/vehicles/[id]/trips?month=2026-11 — kilometrówka auta za miesiąc: przejazdy z numerami, liczniki, stałe trasy. */
export async function GET(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { view: 'documents', module: 'vehicles' })
  if (g.error) return g.error
  const m = new URL(request.url).searchParams.get('month')
  const month = isMonth(m) ? m : todayInPoland().slice(0, 7)
  const { from, to } = monthRange(month)
  const supabase = createServiceRoleClient()
  const [v, trips, before, lastBefore, mm, prev, evs, routes, drivers, company] = await Promise.all([
    supabase.from('vehicles').select('*').eq('id', id).single(),
    supabase.from('vehicle_trips').select('*').eq('vehicle_id', id).gte('trip_date', from).lte('trip_date', to),
    supabase
      .from('vehicle_trips')
      .select('id', { count: 'exact', head: true })
      .eq('vehicle_id', id)
      .lt('trip_date', from),
    supabase
      .from('vehicle_trips')
      .select('odometer_end')
      .eq('vehicle_id', id)
      .lt('trip_date', from)
      .not('odometer_end', 'is', null)
      .order('odometer_end', { ascending: false })
      .limit(1),
    supabase.from('vehicle_mileage_months').select('*').eq('vehicle_id', id).eq('month', month).maybeSingle(),
    supabase
      .from('vehicle_mileage_months')
      .select('odometer_end')
      .eq('vehicle_id', id)
      .eq('month', shiftMonth(month, -1))
      .maybeSingle(),
    supabase
      .from('vehicle_events')
      .select('odometer')
      .eq('vehicle_id', id)
      .eq('status', 'done')
      .lt('event_date', from)
      .not('odometer', 'is', null)
      .order('odometer', { ascending: false })
      .limit(1),
    supabase.from('vehicle_routes').select('*').eq('company_id', String(g.companyId)).order('route_to'),
    supabase
      .from('vehicle_trips')
      .select('driver_name')
      .eq('company_id', String(g.companyId))
      .not('driver_name', 'is', null)
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('companies')
      .select('name, nip, address, street, postal_code, city')
      .eq('id', String(g.companyId))
      .maybeSingle(),
  ])
  if (v.error || !v.data) return apiError(404, 'car_not_found')
  if (trips.error)
    return NextResponse.json(
      { error: safeErrorText(trips.error?.message) },
      { status: safeErrorStatus(trips.error?.message) },
    )
  const vehicle = v.data as MileageVehicle & { initial_odometer: number; driver_name: string | null }
  const savedStart = (mm.data?.odometer_start as number | null | undefined) ?? null
  const savedEnd = (mm.data?.odometer_end as number | null | undefined) ?? null
  const summary = summarizeMonth({
    trips: (trips.data ?? []) as Trip[],
    numberOffset: before.count ?? 0,
    odometerStart: savedStart,
    odometerEnd: savedEnd,
    vehicle,
  })
  const suggestedStart = suggestOdometerStart({
    previousEnd: (prev.data?.odometer_end as number | null | undefined) ?? null,
    tripsBefore: (lastBefore.data ?? []) as Pick<Trip, 'odometer_end'>[],
    eventsBefore: (evs.data ?? []) as { odometer: number | null }[],
    initialOdometer: vehicle.initial_odometer ?? null,
  })
  const driverNames = Array.from(
    new Set(
      [vehicle.driver_name, ...(drivers.data ?? []).map(d => d.driver_name as string | null)].filter(
        (s): s is string => !!s,
      ),
    ),
  ).slice(0, 20)
  return NextResponse.json({
    month,
    vehicle: v.data,
    company: company.data
      ? {
          name: company.data.name as string,
          nip: (company.data.nip as string | null) ?? null,
          address:
            String(company.data.address ?? '')
              .replace(/\s+/g, ' ')
              .trim() ||
            [company.data.street, [company.data.postal_code, company.data.city].filter(Boolean).join(' ')]
              .filter(Boolean)
              .join(', '),
        }
      : null,
    rate: effectiveRate(vehicle),
    summary,
    saved: { odometer_start: savedStart, odometer_end: savedEnd },
    suggested: {
      odometer_start: suggestedStart,
      odometer_end: suggestOdometerEnd(savedStart ?? suggestedStart, summary.totalKm),
    },
    routes: routes.data ?? [],
    drivers: driverNames,
  })
}

/** POST /api/vehicles/[id]/trips — nowy przejazd. Przy aucie prywatnym zapisuje stawkę z dnia wpisu. */
export async function POST(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const { fields, error: invalid } = cleanTripInput(b, false)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const supabase = createServiceRoleClient()
  const { data: v } = await supabase
    .from('vehicles')
    .select('usage_kind, rate_class, rate_per_km')
    .eq('id', id)
    .single()
  const vehicle = (v ?? {}) as MileageVehicle
  const { data, error } = await supabase
    .from('vehicle_trips')
    .insert({
      ...fields,
      rate_per_km: vehicle.usage_kind === 'private' ? effectiveRate(vehicle) : null,
      vehicle_id: id,
      company_id: g.companyId,
      source: 'manual',
      created_by: g.access.user.id,
    })
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  if (b.save_route === true) {
    await supabase.from('vehicle_routes').insert({
      company_id: g.companyId,
      route_from: data.route_from,
      route_to: data.route_to,
      purpose: data.purpose,
      distance_km: data.distance_km,
    })
  }
  return NextResponse.json({ trip: data })
}

/** PATCH /api/vehicles/[id]/trips?month=2026-11 — stan licznika na początek i koniec miesiąca. */
export async function PATCH(request: NextRequest, { params }: Ctx) {
  const { id } = await params
  const g = await requireRowCompanyAccess('vehicles', id, { permission: 'documents', module: 'vehicles', write: true })
  if (g.error) return g.error
  const month = new URL(request.url).searchParams.get('month')
  if (!isMonth(month)) return NextResponse.json({ error: 'Zły miesiąc' }, { status: 400 })
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>
  const odo = (k: string): number | null | undefined => {
    const x = b[k]
    if (x === null || x === '' || x === undefined) return null
    const n = Number(String(x).replace(/\s/g, ''))
    return Number.isFinite(n) && n >= 0 && n <= 3_000_000 ? Math.round(n) : undefined
  }
  const start = odo('odometer_start')
  const end = odo('odometer_end')
  if (start === undefined || end === undefined)
    return NextResponse.json({ error: 'Zły stan licznika' }, { status: 400 })
  if (start !== null && end !== null && end < start)
    return NextResponse.json({ error: 'Licznik na koniec miesiąca jest mniejszy niż na początek' }, { status: 400 })
  const { data, error } = await createServiceRoleClient()
    .from('vehicle_mileage_months')
    .upsert(
      {
        vehicle_id: id,
        company_id: g.companyId,
        month,
        odometer_start: start,
        odometer_end: end,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'vehicle_id,month' },
    )
    .select('*')
    .single()
  if (error)
    return NextResponse.json({ error: safeErrorText(error?.message) }, { status: safeErrorStatus(error?.message) })
  return NextResponse.json({ mileage: data })
}
