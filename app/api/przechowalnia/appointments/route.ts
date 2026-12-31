import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyTires, readBody } from '@/lib/przechowalnia/api'
import { db, listAppointments, overlaps, ownedId } from '@/lib/przechowalnia/server'
import {
  APPOINTMENT_KINDS,
  isUuid,
  localToUtc,
  normPlate,
  num,
  str,
  type AppointmentKind,
} from '@/lib/przechowalnia/core'
import { T } from '@/lib/przechowalnia/texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?company_id&from&to (ISO) — wizyty w zakresie. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompanyTires(companyId)
  if (g.error) return g.error
  const from = sp.get('from') ?? new Date().toISOString()
  const to = sp.get('to') ?? new Date(Date.now() + 7 * 86400000).toISOString()
  try {
    return NextResponse.json({ appointments: await listAppointments(companyId!, from, to) })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

/** POST {date, time, duration_min, kind, customer_id?, set_id?, plate?, contact_name?, contact_phone?, notes?} */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyTires(companyId, true)
  if (g.error) return g.error
  const startsAt = localToUtc(String(body.date ?? ''), String(body.time ?? ''))
  if (!startsAt) return errorJson(T.err.badDate)
  const duration = Math.min(480, Math.max(5, Math.round(num(body.duration_min) ?? 30)))
  if (body.force !== true && (await overlaps(companyId!, startsAt, duration))) return errorJson(T.err.slotTaken, 409)
  // Klient i komplet tylko z tej firmy (audyt C-1)
  const customerId = await ownedId('tire_customers', companyId!, body.customer_id)
  const setId = await ownedId('tire_sets', companyId!, body.set_id)
  if ((isUuid(body.customer_id) && !customerId) || (isUuid(body.set_id) && !setId))
    return errorJson(T.err.notFound, 404)
  const { data, error } = await db()
    .from('tire_appointments')
    .insert({
      company_id: companyId,
      customer_id: customerId,
      set_id: setId,
      plate: normPlate(body.plate) || null,
      contact_name: str(body.contact_name, 200),
      contact_phone: str(body.contact_phone, 40),
      starts_at: startsAt,
      duration_min: duration,
      kind: APPOINTMENT_KINDS.includes(body.kind as AppointmentKind) ? body.kind : 'swap',
      status: 'confirmed',
      source: 'app',
      notes: str(body.notes, 1000),
      created_by: g.actor.id,
    })
    .select('id')
    .single()
  return error ? errorJson(error.message) : NextResponse.json({ id: data.id })
}
