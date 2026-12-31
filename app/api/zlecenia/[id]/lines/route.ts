import { NextRequest } from 'next/server'
import { readBody } from '@/lib/vehicle-history/api'
import { guardOrderRow, result } from '@/lib/service-orders/api'
import { addLine } from '@/lib/service-orders/server'

export const dynamic = 'force-dynamic'

/** POST { kind, name | item_id, qty, unit_price, vat_rate } — część (także z magazynu) albo robocizna. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const g = await guardOrderRow('service_orders', id, true)
  return g.error ?? result(await addLine(g.companyId, id, await readBody(request), g.userId), 201)
}
