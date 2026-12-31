import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings, readBody } from '@/lib/bookings/api'
import { createOffer, listOffers } from '@/lib/bookings/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?company_id — propozycje i wiadomości z ostatnich 30 dni. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardCompanyBookings(companyId)
  if (g.error) return g.error
  try {
    return NextResponse.json(await listOffers(companyId!))
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}

/** POST {company_id, customer_*, channel, service_id?, resource_id?, slots?[{start, resource_id}], from_date?, count?, reschedule_of?} */
export async function POST(request: NextRequest) {
  const body = await readBody(request)
  const companyId = typeof body.company_id === 'string' ? body.company_id : null
  const g = await guardCompanyBookings(companyId, true)
  if (g.error) return g.error
  const r = await createOffer(companyId!, body, g.actor)
  return 'error' in r ? errorJson(r.error) : NextResponse.json(r)
}
