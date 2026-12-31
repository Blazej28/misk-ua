import { NextRequest } from 'next/server'
import { readBody } from '@/lib/vehicle-history/api'
import { guardServiceOrders, result } from '@/lib/service-orders/api'
import { createOrder, listOrders } from '@/lib/service-orders/server'

export const dynamic = 'force-dynamic'

/** GET ?company_id= — zlecenia serwisowe firmy z kwotą brutto; `otwarte=1` bez wydanych i anulowanych. */
export async function GET(request: NextRequest) {
  const companyId = request.nextUrl.searchParams.get('company_id')
  const g = await guardServiceOrders(companyId)
  return g.error ?? result(await listOrders(companyId!, request.nextUrl.searchParams.has('otwarte')))
}

/** POST { company_id, item_name, problem, customer_name, … } — przyjęcie do naprawy (numer nadaje serwer). */
export async function POST(request: NextRequest) {
  const b = await readBody(request)
  const companyId = typeof b.company_id === 'string' ? b.company_id : null
  const g = await guardServiceOrders(companyId, true)
  return g.error ?? result(await createOrder(companyId!, b, g.userId), 201)
}
