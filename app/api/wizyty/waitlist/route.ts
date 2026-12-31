import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, readBody, rowCompany } from '@/lib/bookings/api'
import { listWaitlist, saveWaitlist } from '@/lib/bookings/server'
import { isUuid } from '@/lib/bookings/core'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyBookings(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json({ waitlist: await listWaitlist(companyId!) })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

/** POST {company_id, id?, customer_*, service_id?, resource_id?, date_from, date_to, notes?, status?} */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  if (isUuid(body.id) && (await rowCompany('booking_waitlist', body.id)) !== companyId) return errorJson('id', 404)
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const r = await saveWaitlist(companyId!, body)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
