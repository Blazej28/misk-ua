import { NextRequest, NextResponse } from 'next/server'
import { errorJson, guardCompanyBookings } from '@/lib/bookings/api'
import { customerHistory, customersSummary } from '@/lib/bookings/server'
import { safeErrorText } from '@/lib/security/safe-error'

export const dynamic = 'force-dynamic'

/** GET ?company_id — klienci z wizyt; ?phone= | ?contractor_key= | ?name= — historia wizyt klienta. */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams
  const companyId = sp.get('company_id')
  const g = await guardCompanyBookings(companyId)
  if (g.error) return g.error
  try {
    const phone = sp.get('phone')
    const contractorKey = sp.get('contractor_key')
    const name = sp.get('name')
    if (phone || contractorKey || name)
      return NextResponse.json({ history: await customerHistory(companyId!, { phone, contractorKey, name }) })
    return NextResponse.json({ customers: await customersSummary(companyId!) })
  } catch (e) {
    return errorJson((e as Error).message, 500)
  }
}
