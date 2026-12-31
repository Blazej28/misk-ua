import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, readBody } from '@/lib/bookings/api'
import {
  cleanCustomer,
  createAppointment,
  getAppointment,
  listAppointments,
  sendConfirmation,
} from '@/lib/bookings/server'
import { localToUtc } from '@/lib/przechowalnia/core'
import { str } from '@/lib/bookings/core'
import { T } from '@/lib/bookings/texts'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?company_id&from&to (ISO) — wizyty i wymiany z Przechowalni opon w zakresie. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompanyBookings(companyId)
  if (g.error) return g.error
  const from = sp.get('from') ?? new Date().toISOString()
  const to = sp.get('to') ?? new Date(Date.now() + 7 * 86400000).toISOString()
  try {
    return NextResponse.json(await listAppointments(companyId!, from, to))
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

/** POST {company_id, service_id?, resource_id?, date, time, duration_min?, customer_*, channel?, notes?, notify?, outside_hours?} */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const startsAt = localToUtc(String(body.date ?? ''), String(body.time ?? ''))
  if (!startsAt) return errorJson(T.err.badDate)
  const customer = cleanCustomer(body)
  const r = await createAppointment(
    companyId!,
    {
      serviceId: body.service_id,
      resourceId: body.resource_id,
      startsAt,
      minutes: Number(body.duration_min) || 30,
      customer,
      notes: str(body.notes, 2000),
      source: 'app',
      outsideHours: body.outside_hours === true,
    },
    g.actor,
  )
  if ('error' in r) return errorJson(r.error, 409)
  let message = null
  if (body.notify === true && (customer.phone || customer.email)) {
    const a = await getAppointment(companyId!, r.id)
    message = await sendConfirmation(companyId!, r, customer, a?.service_name ?? null)
  }
  return NextResponse.json({ ...r, message })
}
