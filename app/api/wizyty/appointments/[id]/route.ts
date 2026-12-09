import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, notFound, readBody, rowCompany } from '@/lib/bookings/api'
import { updateAppointment } from '@/lib/bookings/server'

export const dynamic = 'force-dynamic'

/** PATCH {action: done|no_show|cancel|move|assign|notes, date?, time?, resource_id?, reason?, notify?, notes?} */
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const companyId = await rowCompany('booking_appointments', id)
  if (!companyId) return notFound()
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const r = await updateAppointment(companyId, id, await readBody(request), 'owner')
  return 'error' in r ? errorJson(r.error, 409) : NextResponse.json(r)
}
