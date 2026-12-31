import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings } from '@/lib/bookings/api'
import { findSlots, slotsForDay } from '@/lib/bookings/server'
import { isDate, isUuid } from '@/lib/bookings/core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/**
 * GET ?company_id&service_id&resource_id&date — wolne godziny dnia;
 * GET ?company_id&service_id&find=N&from_date&exclude=<id wizyty> — N propozycji z kolejnych dni.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompanyBookings(companyId)
  if (g.error) return g.error
  const resourceId = isUuid(sp.get('resource_id')) ? sp.get('resource_id') : null
  const minutes = Number(sp.get('minutes')) || 30
  try {
    if (sp.get('find')) {
      const exclude = sp.get('exclude')
      const slots = await findSlots(companyId!, {
        serviceId: sp.get('service_id'),
        resourceId,
        fromDate: sp.get('from_date'),
        count: Math.min(10, Number(sp.get('find')) || 2),
        minutes,
        exceptAppointmentId: isUuid(exclude) ? exclude : undefined,
      })
      return NextResponse.json({ slots })
    }
    const date = sp.get('date')
    if (!isDate(date)) return errorJson('date')
    const exclude = sp.get('exclude')
    return NextResponse.json({
      slots: await slotsForDay(
        companyId!,
        sp.get('service_id'),
        date,
        resourceId,
        minutes,
        isUuid(exclude) ? exclude : undefined,
      ),
    })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}
